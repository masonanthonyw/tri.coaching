import { useEffect, useRef, useState } from 'react';
import { db, q } from './db.js';
import { fmtDuration, fmtDistance, fmtSpeedFor, trainingLoad } from './metrics.js';
import { planSummary, describe } from './structure.js';
import { Comments, DateModal, Modal, ask } from './ui.jsx';
import { ClockInput, DistanceInput, DatePick } from './fields.jsx';
import { Icon } from './icons.jsx';
import StepEditor, { BlockPalette, WorkoutGraph } from './StepEditor.jsx';
import StrengthEditor, { StrengthLog } from './StrengthEditor.jsx';
import { WorkoutFuel } from './fuelui.jsx';
import templates from './templates.json';
import * as D from './dates.js';

export const SPORTS = ['swim', 'bike', 'run', 'brick', 'strength', 'mobility', 'other'];
const LIFTS = ['strength', 'mobility'];
const cap = s => s[0].toUpperCase() + s.slice(1);

// The fields a workout carries into the library and back.
const PLAN_KEYS = ['title', 'sport', 'description', 'steps', 'exercises', 'planned_duration_min', 'planned_distance_m', 'planned_tss', 'session_rpe'];
const pick = w => Object.fromEntries(PLAN_KEYS.map(k => [k, w[k] ?? null]));
const fromAct = a => ({ duration: a?.duration_s ?? '', distance: a?.distance_m ?? '', avg_hr: a?.avg_hr ?? '', avg_power: a?.avg_power ?? '', rpe: a?.rpe ?? '', notes: a?.notes ?? '' });

// One screen for a planned workout, laid out like TrainingPeaks' quick view:
// summary and block palette on top, the profile graph, then planned vs completed beside the step editor.
export default function WorkoutModal({ me, athlete, workout, fit, onClose, onSaved, onOpenActivity, libraryItem }) {
  const [w, setW] = useState({ title: '', description: '', steps: [], exercises: [], log: {}, ...workout });
  const [act, setAct] = useState(null);
  const [done, setDone] = useState(fromAct(null));
  const [lib, setLib] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const saved = useRef(null); // what was last saved, to warn before throwing edits away
  const isNew = !w.id;
  const inLibrary = Boolean(libraryItem);
  const set = patch => setW(cur => ({ ...cur, ...patch }));
  const setD = patch => setDone(cur => ({ ...cur, ...patch }));
  const lifts = LIFTS.includes(w.sport) || w.exercises?.length > 0;
  const plan = planSummary(w.steps || [], w.sport, athlete);
  const hasSteps = (w.steps || []).length > 0;
  const unitSport = w.sport === 'brick' ? 'bike' : w.sport;
  const manual = !act || act.source === 'manual'; // file uploads keep the watch's numbers
  const snapshot = () => JSON.stringify([w, done]);
  if (saved.current == null) saved.current = snapshot();

  useEffect(() => {
    if (!w.activity_id) return;
    q(db.from('activities').select('*').eq('id', w.activity_id).single())
      .then(a => { setAct(a); setDone(fromAct(a)); saved.current = JSON.stringify([w, fromAct(a)]); })
      .catch(() => setAct(null));
  }, [w.activity_id]);
  useEffect(() => { if (isNew && !inLibrary) q(db.from('library').select('*').order('title')).then(setLib).catch(() => {}); }, [isNew, inLibrary]);

  // Planned totals: from the structure when there is one, otherwise what the coach typed.
  function plannedRow() {
    const rpeTss = w.session_rpe && w.planned_duration_min ? Math.round(trainingLoad({ duration_s: w.planned_duration_min * 60, rpe: +w.session_rpe }, {}).tss) : null;
    return {
      planned_duration_min: hasSteps && plan.seconds ? Math.round(plan.seconds / 60) : (+w.planned_duration_min || null),
      planned_distance_m: hasSteps && plan.meters ? plan.meters : (+w.planned_distance_m || null),
      planned_tss: hasSteps && plan.tss ? plan.tss : (+w.planned_tss || rpeTss || null),
    };
  }
  const P = plannedRow();

  const filled = ['duration', 'distance', 'avg_hr', 'avg_power', 'rpe', 'notes'].some(k => done[k] !== '' && done[k] != null);

  // Typing into the Completed column logs the session by hand, as in TrainingPeaks.
  async function saveCompleted(workoutId) {
    if (!act && !filled) return null;
    if (act && !manual) {
      if (String(done.rpe) === String(act.rpe ?? '') && done.notes === (act.notes ?? '')) return act;
      const next = { ...act, rpe: +done.rpe || null, notes: done.notes };
      const patch = { rpe: next.rpe, notes: next.notes, ...(act.tss == null || act.tss_method === 'rpe' ? trainingLoad(next, athlete) : {}) };
      await q(db.from('activities').update(patch).eq('id', act.id));
      return { ...act, ...patch };
    }
    const sport = ['swim', 'bike', 'run', ...LIFTS].includes(w.sport) ? w.sport : w.sport === 'brick' ? 'bike' : 'other';
    const a = {
      athlete_id: athlete.id, date: w.date, sport, title: w.title.trim() || `${cap(w.sport)} workout`, source: 'manual',
      duration_s: +done.duration, distance_m: +done.distance || null, avg_hr: +done.avg_hr || null, avg_power: +done.avg_power || null,
      np: sport === 'bike' && +done.avg_power ? +done.avg_power : null, rpe: +done.rpe || null, notes: done.notes,
      avg_speed: +done.distance && +done.duration ? +done.distance / +done.duration : null,
    };
    const row = { ...a, ...trainingLoad(a, athlete) };
    if (act) { await q(db.from('activities').update(row).eq('id', act.id)); return { ...act, ...row }; }
    const [made] = await q(db.from('activities').insert(row).select());
    await q(db.from('workouts').update({ activity_id: made.id }).eq('id', workoutId));
    return made;
  }

  async function save(close) {
    if (!inLibrary && manual && (act || filled) && !done.duration) return setMsg({ ok: false, text: 'Enter the completed time, or clear the Completed column.' });
    setBusy(true); setMsg(null);
    try {
      const row = { ...pick(w), title: w.title.trim() || `${cap(w.sport)} workout`, ...P, session_rpe: +w.session_rpe || null };
      let id = w.id;
      if (inLibrary) {
        if (libraryItem.id) await q(db.from('library').update({ title: row.title, sport: row.sport, data: row }).eq('id', libraryItem.id));
        else await q(db.from('library').insert({ title: row.title, sport: row.sport, data: row }));
      } else if (isNew) {
        [{ id }] = await q(db.from('workouts').insert({ ...row, athlete_id: athlete.id, date: w.date, log: w.log, created_by: me.id }).select('id'));
        set({ id }); // if the next step fails, saving again updates this workout instead of adding a second one
      } else await q(db.from('workouts').update({ ...row, date: w.date, log: w.log }).eq('id', id));
      const a = inLibrary ? null : await saveCompleted(id);
      onSaved();
      if (close) return onClose();
      const next = { ...w, id, activity_id: a?.id ?? w.activity_id };
      setW(next); setAct(a); saved.current = JSON.stringify([next, done]);
      setMsg({ ok: true, text: 'Saved.' });
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  }
  async function close() {
    if (snapshot() !== saved.current && !await ask('Discard your unsaved changes?', 'Discard')) return;
    onClose();
  }
  async function saveToLibrary() {
    const row = { ...pick(w), ...P, title: w.title.trim() || `${cap(w.sport)} workout` };
    await q(db.from('library').insert({ title: row.title, sport: row.sport, data: row }))
      .then(() => setMsg({ ok: true, text: 'Saved to your library.' })).catch(e => setMsg({ ok: false, text: e.message }));
  }
  async function remove() {
    if (!await ask(inLibrary ? 'Delete this library workout?' : 'Delete this workout?')) return;
    try { await q(inLibrary ? db.from('library').delete().eq('id', libraryItem.id) : db.from('workouts').delete().eq('id', w.id)); onSaved(); onClose(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function copyTo(date) {
    await q(db.from('workouts').insert({ ...pick(w), ...P, athlete_id: athlete.id, date, created_by: me.id }))
      .then(() => { setMsg({ ok: true, text: `Copied to ${D.label(date)}.` }); onSaved(); }).catch(e => setMsg({ ok: false, text: e.message }));
  }
  async function unlink() {
    try { await q(db.from('workouts').update({ activity_id: null }).eq('id', w.id)); set({ activity_id: null }); setAct(null); setDone(fromAct(null)); onSaved(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  function applyTemplate(key) {
    const src = key.startsWith('b:') ? templates[+key.slice(2)].data : lib.find(l => l.id === key.slice(2))?.data;
    if (src) setW(cur => ({ ...cur, ...structuredClone(src) }));
  }

  // The big readout shows what was done once there is something, otherwise the plan.
  const shownSecs = act ? act.duration_s : done.duration || P.planned_duration_min * 60;
  const shownMeters = act ? act.distance_m : done.distance || P.planned_distance_m;
  const shownTss = act?.tss != null ? Math.round(act.tss) : P.planned_tss;
  const pace = (m, s) => (m && s ? fmtSpeedFor(unitSport, m / s) : '');
  const out = v => <output>{v === '' || v == null ? '' : v}</output>;

  const header = inLibrary ? <h2>Library workout</h2> : (
    <div className="wo-head">
      <DatePick value={w.date} onChange={date => date && set({ date })} label="Workout date">
        <b>{D.label(w.date, { weekday: 'long' })}</b> {D.label(w.date, { month: 'long', day: 'numeric', year: 'numeric' })}
      </DatePick>
      {fit && <span className="fff">
        <i className="ctl">Fitness <b>{Math.round(fit.ctl)}</b></i><i className="atl">Fatigue <b>{Math.round(fit.atl)}</b></i><i className="tsb">Form <b>{Math.round(fit.tsb)}</b></i>
      </span>}
    </div>
  );
  const footer = <>
    {!isNew && !inLibrary && <button className="btn sm ghost" onClick={() => setCopying(true)}>Copy to date</button>}
    {!inLibrary && <button className="btn sm ghost" onClick={saveToLibrary}>Save to library</button>}
    {(!isNew || libraryItem?.id) && <button className="btn sm ghost danger" onClick={remove}>Delete</button>}
    {msg && <span className={msg.ok ? 'ok small' : 'err small'} role="status">{msg.text}</span>}
    <span className="grow" />
    <button className="btn sm ghost" onClick={close}>Cancel</button>
    <button className="btn sm" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save'}</button>
    <button className="btn sm red" disabled={busy} onClick={() => save(true)}>Save &amp; close</button>
  </>;

  return (
    <Modal size="xl" header={header} footer={footer} onClose={close}>
      <div className="wo-top">
        <div className="wo-card">
          <input className="wo-title" aria-label="Workout title" placeholder="Untitled workout" value={w.title} onChange={e => set({ title: e.target.value })} />
          <div className="wo-read">
            <label className={`wo-sport ${w.sport}`}><Icon name={w.sport} size={24} />
              <select aria-label="Sport" value={w.sport} onChange={e => set({ sport: e.target.value })}>{SPORTS.map(s => <option key={s} value={s}>{cap(s)}</option>)}</select>
            </label>
            <b>{shownSecs ? fmtDuration(shownSecs) : '--:--:--'}</b>
            {!lifts && <b>{shownMeters ? fmtDistance(unitSport, shownMeters) : `-- ${unitSport === 'swim' ? 'yd' : 'mi'}`}</b>}
            <b>{shownTss ?? '--'} <small>TSS</small></b>
          </div>
          {isNew && !inLibrary && (
            <select className="wo-lib" aria-label="Start from the library" value="" onChange={e => e.target.value && applyTemplate(e.target.value)}>
              <option value="">Start from a library workout…</option>
              <optgroup label="Built-in">{templates.map((t, i) => <option key={i} value={`b:${i}`}>{t.title}</option>)}</optgroup>
              {lib.length > 0 && <optgroup label="My library">{lib.map(l => <option key={l.id} value={`l:${l.id}`}>{cap(l.sport)}: {l.title}</option>)}</optgroup>}
            </select>
          )}
        </div>
        {act && (
          <div className="wo-side">
            <button className="btn sm ink" onClick={() => onOpenActivity(act)}>Analyze</button>
            {!manual && <button className="btn sm ghost" onClick={unlink}>Unlink file</button>}
          </div>
        )}
        {!lifts && <BlockPalette sport={w.sport} onAdd={item => set({ steps: [...(w.steps || []), item] })} />}
      </div>
      {!lifts && hasSteps && <WorkoutGraph big items={w.steps} sport={w.sport} athlete={athlete} />}

      <div className="wo-body">
        <div className="wo-left">
          <div>
            <table className="pvc">
              <thead><tr><th /><th>Planned</th>{!inLibrary && <th>Completed</th>}<th /></tr></thead>
              <tbody>
                <tr><th>Duration</th>
                  <td>{hasSteps ? out(fmtDuration(plan.seconds)) : <ClockInput label="Planned time" placeholder="h:mm:ss"
                    value={w.planned_duration_min ? w.planned_duration_min * 60 : ''} onChange={v => set({ planned_duration_min: v ? Math.round(v / 60) : '' })} />}</td>
                  {!inLibrary && <td>{manual ? <ClockInput label="Completed time" placeholder="h:mm:ss" value={done.duration} onChange={v => setD({ duration: v })} /> : out(fmtDuration(act.duration_s))}</td>}
                  <td className="u">h:m:s</td></tr>
                {!lifts && <>
                  <tr><th>Distance</th>
                    <td>{hasSteps ? out(fmtDistance(unitSport, plan.meters)) : <DistanceInput label="Planned distance" meters={w.planned_distance_m ?? ''} unit={unitSport === 'swim' ? 'yd' : 'mi'} onChange={m => set({ planned_distance_m: m })} />}</td>
                    {!inLibrary && <td>{manual ? <DistanceInput label="Completed distance" meters={done.distance} unit={unitSport === 'swim' ? 'yd' : 'mi'} onChange={m => setD({ distance: m })} /> : out(fmtDistance(act.sport, act.distance_m))}</td>}
                    <td className="u" /></tr>
                  <tr><th>{unitSport === 'bike' ? 'Avg speed' : 'Avg pace'}</th>
                    <td>{out(pace(P.planned_distance_m, P.planned_duration_min * 60))}</td>
                    {!inLibrary && <td>{out(act && !manual ? fmtSpeedFor(act.sport, act.avg_speed) : pace(done.distance, done.duration))}</td>}
                    <td className="u" /></tr>
                </>}
                <tr><th>TSS</th>
                  <td>{hasSteps ? out(plan.tss) : <input type="number" min="0" aria-label="Planned TSS" value={w.planned_tss ?? ''} onChange={e => set({ planned_tss: e.target.value })} />}</td>
                  {!inLibrary && <td>{out(act?.tss != null ? Math.round(act.tss) : '')}</td>}
                  <td className="u">TSS</td></tr>
                {!lifts && <tr><th>IF</th><td>{out(hasSteps ? plan.if : '')}</td>{!inLibrary && <td>{out(act?.intensity)}</td>}<td className="u">IF</td></tr>}
                <tr><th>RPE</th>
                  <td><input type="number" min="1" max="10" aria-label="Planned session RPE" value={w.session_rpe ?? ''} onChange={e => set({ session_rpe: e.target.value })} /></td>
                  {!inLibrary && <td><input type="number" min="1" max="10" aria-label="Completed RPE" value={done.rpe} onChange={e => setD({ rpe: e.target.value })} /></td>}
                  <td className="u">1–10</td></tr>
                {act && !lifts && <>
                  {act.elev_gain_m != null && <tr><th>Elevation gain</th><td /><td>{out(Math.round(act.elev_gain_m * 3.28084))}</td><td className="u">ft</td></tr>}
                  {act.work_kj != null && <tr><th>Work</th><td /><td>{out(act.work_kj)}</td><td className="u">kJ</td></tr>}
                </>}
              </tbody>
            </table>
            {!inLibrary && !lifts && (
              <table className="pvc">
                <thead><tr><th /><th>Avg</th><th>Max</th><th /></tr></thead>
                <tbody>
                  <tr><th>Heart rate</th>
                    <td>{manual ? <input type="number" aria-label="Average heart rate" value={done.avg_hr} onChange={e => setD({ avg_hr: e.target.value })} /> : out(act.avg_hr)}</td>
                    <td>{out(act?.max_hr)}</td><td className="u">bpm</td></tr>
                  {unitSport !== 'swim' && <tr><th>Power</th>
                    <td>{manual ? <input type="number" aria-label="Average power" value={done.avg_power} onChange={e => setD({ avg_power: e.target.value })} /> : out(act.avg_power)}</td>
                    <td>{out(act?.max_power)}</td><td className="u">W</td></tr>}
                  {act?.np && <tr><th>Normalized power</th><td>{out(act.np)}</td><td /><td className="u">W</td></tr>}
                  {act?.avg_cadence && <tr><th>Cadence</th><td>{out(act.avg_cadence * (act.sport === 'run' ? 2 : 1))}</td><td /><td className="u">{act.sport === 'run' ? 'spm' : 'rpm'}</td></tr>}
                </tbody>
              </table>
            )}
            {!inLibrary && !act && <p className="small muted" style={{ marginTop: 8 }}>Fill in Completed to log it by hand, or upload the watch file and it links on its own.</p>}
          </div>
          <div className="stack">
            <label>Description<textarea rows={4} value={w.description || ''} onChange={e => set({ description: e.target.value })}
              placeholder="Purpose of the session, fueling, how it should feel" /></label>
            {!inLibrary && <WorkoutFuel athlete={athlete} workout={{ ...w, ...P }} activity={act} />}
            {!inLibrary && <label>Post-activity notes<textarea rows={3} value={done.notes} maxLength={2000} onChange={e => setD({ notes: e.target.value })}
              placeholder="How it felt" /></label>}
            {!isNew && !inLibrary && <div><span className="lbl">Comments</span><Comments me={me} athleteId={athlete.id} workoutId={w.id} /></div>}
          </div>
        </div>

        <div className="wo-right">
          <div className="row between">
            <h3>{lifts ? 'Lifts' : 'Workout details'}</h3>
            {lifts ? <span className="small muted">Group letters (A1, A2…) mark supersets</span>
              : hasSteps && <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(`${w.title}\n${describe(w.steps, w.sport, athlete)}`)
                .then(() => setMsg({ ok: true, text: 'Workout copied as text.' })).catch(() => setMsg({ ok: false, text: "Couldn't copy on this device." }))}>Copy as text</button>}
          </div>
          {lifts ? <>
            <StrengthEditor exercises={w.exercises || []} onChange={exercises => set({ exercises })} />
            {!inLibrary && w.exercises?.length > 0 && <><h3>Log your sets</h3><StrengthLog exercises={w.exercises} log={w.log || {}} onChange={log => set({ log })} /></>}
          </> : hasSteps ? <StepEditor items={w.steps} sport={w.sport} athlete={athlete} onChange={steps => set({ steps })} />
            : <p className="empty">The steps of your workout show here once you add a block above. Or just type the planned time, distance and TSS on the left.</p>}
        </div>
      </div>
      {copying && <DateModal title="Copy to another day" action="Copy" value={D.addDays(w.date, 7)} onPick={copyTo} onClose={() => setCopying(false)} />}
    </Modal>
  );
}
