import { useEffect, useState } from 'react';
import { supabase, q } from './supabase.js';
import { fmtDuration, fmtDistance, compliance, trainingLoad } from './metrics.js';
import { planSummary, describe } from './structure.js';
import { Modal, Comments } from './ui.jsx';
import { ClockInput, DistanceInput } from './fields.jsx';
import StepEditor from './StepEditor.jsx';
import StrengthEditor, { StrengthLog } from './StrengthEditor.jsx';
import templates from './templates.json';
import * as D from './dates.js';

export const SPORTS = ['swim', 'bike', 'run', 'brick', 'strength', 'mobility', 'other'];
const LIFTS = ['strength', 'mobility'];
const cap = s => s[0].toUpperCase() + s.slice(1);

// The fields a workout carries into the library and back.
const PLAN_KEYS = ['title', 'sport', 'description', 'steps', 'exercises', 'planned_duration_min', 'planned_distance_m', 'planned_tss', 'session_rpe'];
const pick = w => Object.fromEntries(PLAN_KEYS.map(k => [k, w[k] ?? null]));

export default function WorkoutModal({ me, athlete, workout, onClose, onSaved, onOpenActivity, libraryItem }) {
  const [w, setW] = useState({ title: '', description: '', steps: [], exercises: [], log: {}, ...workout });
  const [tab, setTab] = useState('plan');
  const [act, setAct] = useState(null);
  const [lib, setLib] = useState([]);
  const [msg, setMsg] = useState(null);
  const isNew = !w.id;
  const inLibrary = Boolean(libraryItem);
  const set = patch => setW(cur => ({ ...cur, ...patch }));
  const lifts = LIFTS.includes(w.sport) || w.exercises?.length > 0;
  const plan = planSummary(w.steps || [], w.sport, athlete);
  const hasSteps = (w.steps || []).length > 0;

  useEffect(() => {
    if (w.activity_id) q(supabase.from('activities').select('*').eq('id', w.activity_id).single()).then(setAct).catch(() => setAct(null));
  }, [w.activity_id]);
  useEffect(() => { if (isNew && !inLibrary) q(supabase.from('library').select('*').order('title')).then(setLib).catch(() => {}); }, [isNew, inLibrary]);

  // Planned totals: from the structure when there is one, otherwise what the coach typed.
  function plannedRow() {
    const rpeTss = w.session_rpe && w.planned_duration_min ? Math.round(trainingLoad({ duration_s: w.planned_duration_min * 60, rpe: +w.session_rpe }, {}).tss) : null;
    return {
      planned_duration_min: hasSteps && plan.seconds ? Math.round(plan.seconds / 60) : (+w.planned_duration_min || null),
      planned_distance_m: hasSteps && plan.meters ? plan.meters : (+w.planned_distance_m || null),
      planned_tss: hasSteps && plan.tss ? plan.tss : (+w.planned_tss || rpeTss || null),
    };
  }

  async function save() {
    try {
      const row = { ...pick(w), title: w.title.trim() || `${cap(w.sport)} workout`, ...plannedRow(), session_rpe: +w.session_rpe || null };
      if (inLibrary) {
        if (libraryItem.id) await q(supabase.from('library').update({ title: row.title, sport: row.sport, data: row }).eq('id', libraryItem.id));
        else await q(supabase.from('library').insert({ title: row.title, sport: row.sport, data: row }));
      } else if (isNew) await q(supabase.from('workouts').insert({ ...row, athlete_id: athlete.id, date: w.date, log: w.log, created_by: me.id }));
      else await q(supabase.from('workouts').update({ ...row, date: w.date, log: w.log }).eq('id', w.id));
      onSaved(); onClose();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function saveToLibrary() {
    const row = { ...pick(w), ...plannedRow(), title: w.title.trim() || `${cap(w.sport)} workout` };
    await q(supabase.from('library').insert({ title: row.title, sport: row.sport, data: row }))
      .then(() => setMsg({ ok: true, text: 'Saved to your library.' })).catch(e => setMsg({ ok: false, text: e.message }));
  }
  async function remove() {
    if (!confirm(inLibrary ? 'Delete this library workout?' : 'Delete this workout?')) return;
    if (inLibrary) await q(supabase.from('library').delete().eq('id', libraryItem.id));
    else await q(supabase.from('workouts').delete().eq('id', w.id));
    onSaved(); onClose();
  }
  async function copyTo() {
    const date = prompt('Copy to which date? (YYYY-MM-DD)', D.addDays(w.date, 7));
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    await q(supabase.from('workouts').insert({ ...pick(w), ...plannedRow(), athlete_id: athlete.id, date, created_by: me.id }))
      .then(() => { setMsg({ ok: true, text: `Copied to ${D.label(date)}.` }); onSaved(); }).catch(e => setMsg({ ok: false, text: e.message }));
  }
  async function unlink() {
    await q(supabase.from('workouts').update({ activity_id: null }).eq('id', w.id));
    set({ activity_id: null }); setAct(null); onSaved();
  }
  function applyTemplate(key) {
    const src = key.startsWith('b:') ? templates[+key.slice(2)].data : lib.find(l => l.id === key.slice(2))?.data;
    if (src) setW(cur => ({ ...cur, ...structuredClone(src) }));
  }

  const status = act ? compliance({ ...w, ...plannedRow() }, act, D.today()) : null;
  const tabs = [['plan', 'Plan'], ...(!inLibrary ? [['done', act ? 'Completed' : lifts ? 'Log & complete' : 'Complete']] : []),
    ...(!isNew && !inLibrary ? [['comments', 'Comments']] : [])];

  return (
    <Modal title={inLibrary ? `Library: ${w.title || 'New workout'}` : isNew ? 'New workout' : w.title} onClose={onClose}
      actions={<>
        {!isNew && !inLibrary && <button className="btn sm" onClick={copyTo}>Copy to date</button>}
        {!inLibrary && <button className="btn sm" onClick={saveToLibrary}>Save to library</button>}
        {(!isNew || (inLibrary && libraryItem.id)) && <button className="btn sm" onClick={remove}>Delete</button>}
        <button className="btn sm red" onClick={save}>Save</button>
      </>}>
      {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'plan' && <>
        {isNew && !inLibrary && (
          <label>Start from the library
            <select value="" onChange={e => e.target.value && applyTemplate(e.target.value)}>
              <option value="">Choose a saved workout…</option>
              <optgroup label="Built-in">{templates.map((t, i) => <option key={i} value={`b:${i}`}>{t.title}</option>)}</optgroup>
              {lib.length > 0 && <optgroup label="My library">{lib.map(l => <option key={l.id} value={`l:${l.id}`}>{cap(l.sport)}: {l.title}</option>)}</optgroup>}
            </select>
          </label>
        )}
        <div className="grid4">
          {!inLibrary && <label>Date<input type="date" value={w.date} onChange={e => set({ date: e.target.value })} required /></label>}
          <label>Sport<select value={w.sport} onChange={e => set({ sport: e.target.value })}>{SPORTS.map(s => <option key={s} value={s}>{cap(s)}</option>)}</select></label>
          <label style={{ gridColumn: inLibrary ? 'span 3' : 'span 2' }}>Title<input value={w.title} onChange={e => set({ title: e.target.value })} placeholder="e.g. 5 x 4 min VO2 max" /></label>
        </div>
        <label>Description and coach notes<textarea rows={2} value={w.description || ''} onChange={e => set({ description: e.target.value })}
          placeholder="Purpose of the session, fueling, how it should feel" /></label>

        <div className="stats">
          <Stat k="Planned time" v={fmtDuration(plannedRow().planned_duration_min * 60) || '—'} />
          {!lifts && <Stat k="Distance" v={plannedRow().planned_distance_m ? fmtDistance(w.sport === 'brick' ? 'bike' : w.sport, plannedRow().planned_distance_m) : '—'} />}
          <Stat k="Planned TSS" v={plannedRow().planned_tss ?? '—'} />
          {hasSteps && <Stat k="IF" v={plan.if || '—'} />}
          {hasSteps && <Stat k="Steps" v={plan.steps} />}
          {lifts && <Stat k="Lifts" v={w.exercises.length} />}
          {lifts && <Stat k="Total sets" v={w.exercises.reduce((n, x) => n + (parseInt(x.sets, 10) || 0), 0)} />}
        </div>

        {!hasSteps && (
          <div className="grid4">
            <label>Planned time (h:mm:ss)<ClockInput label="Planned time" placeholder="1:00:00"
              value={w.planned_duration_min ? w.planned_duration_min * 60 : ''} onChange={v => set({ planned_duration_min: v ? Math.round(v / 60) : '' })} /></label>
            {!lifts && <label>Planned distance<DistanceInput label="Planned distance" meters={w.planned_distance_m ?? ''} unit={w.sport === 'swim' ? 'yd' : 'mi'}
              onChange={m => set({ planned_distance_m: m })} /></label>}
            <label>Planned TSS<input type="number" min="0" value={w.planned_tss ?? ''} onChange={e => set({ planned_tss: e.target.value })} /></label>
            <label>Session RPE (1–10)<input type="number" min="1" max="10" value={w.session_rpe ?? ''} onChange={e => set({ session_rpe: e.target.value })} /></label>
          </div>
        )}

        {lifts ? <>
          <div className="row between"><h3>Lifts</h3><span className="small muted">Group letters (A1, A2…) mark supersets</span></div>
          <StrengthEditor exercises={w.exercises || []} onChange={exercises => set({ exercises })} />
        </> : <>
          <div className="row between">
            <h3>Structure</h3>
            {hasSteps && <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(`${w.title}\n${describe(w.steps, w.sport, athlete)}`)
              .then(() => setMsg({ ok: true, text: 'Workout copied as text.' }))}>Copy as text</button>}
          </div>
          <StepEditor items={w.steps || []} sport={w.sport} athlete={athlete} onChange={steps => set({ steps })} />
        </>}
      </>}

      {tab === 'done' && (act ? (
        <div className={`panel c-${status}`}>
          <div className="panel-head"><h3>Completed: {act.title}</h3><span className="status" /></div>
          <div className="stats">
            <Stat k="Time" v={fmtDuration(act.duration_s)} s={w.planned_duration_min ? `of ${fmtDuration(w.planned_duration_min * 60)}` : ''} />
            <Stat k="Distance" v={fmtDistance(act.sport, act.distance_m) || '—'} />
            <Stat k="TSS" v={act.tss != null ? Math.round(act.tss) : '—'} s={w.planned_tss ? `of ${w.planned_tss}` : ''} />
            {act.np && <Stat k="NP" v={`${act.np} W`} />}
            {act.avg_hr && <Stat k="Avg HR" v={`${act.avg_hr} bpm`} />}
            {act.rpe && <Stat k="RPE" v={act.rpe} />}
          </div>
          <div className="row gap" style={{ marginTop: 10 }}>
            <button className="btn sm ink" onClick={() => onOpenActivity(act)}>Open activity</button>
            <button className="btn sm" onClick={unlink}>Unlink</button>
          </div>
          {lifts && <div style={{ marginTop: 12 }}><StrengthLog exercises={w.exercises} log={w.log || {}} onChange={log => set({ log })} /></div>}
        </div>
      ) : (
        <>
          {lifts && <StrengthLog exercises={w.exercises} log={w.log || {}} onChange={log => set({ log })} />}
          {isNew ? <p className="muted">Save the workout first, then mark it complete.</p>
            : <ManualComplete w={w} athlete={athlete} onDone={a => { set({ activity_id: a.id }); setAct(a); onSaved(); }} saveLog={() => q(supabase.from('workouts').update({ log: w.log }).eq('id', w.id))} />}
        </>
      ))}

      {tab === 'comments' && <Comments me={me} athleteId={athlete.id} workoutId={w.id} />}
    </Modal>
  );
}

const Stat = ({ k, v, s }) => <div className="stat"><span>{k}</span><b>{v}</b>{s && <small>{s}</small>}</div>;

// Mark a workout done by hand (strength, or anything without a watch file).
function ManualComplete({ w, athlete, onDone, saveLog }) {
  const [f, setF] = useState({ duration: w.planned_duration_min ? w.planned_duration_min * 60 : '', distance: '', avg_hr: '', avg_power: '', rpe: w.session_rpe || '', notes: '' });
  const [err, setErr] = useState(null);
  const set = patch => setF({ ...f, ...patch });
  const sport = ['swim', 'bike', 'run'].includes(w.sport) ? w.sport : w.sport === 'brick' ? 'bike' : LIFTS.includes(w.sport) ? w.sport : 'other';
  async function submit() {
    try {
      if (!f.duration) throw new Error('Enter how long it took');
      const a = {
        athlete_id: athlete.id, date: w.date, sport, title: w.title, source: 'manual',
        duration_s: f.duration, distance_m: +f.distance || null, avg_hr: +f.avg_hr || null, avg_power: +f.avg_power || null,
        np: sport === 'bike' && +f.avg_power ? +f.avg_power : null, rpe: +f.rpe || null, notes: f.notes,
        avg_speed: +f.distance && f.duration ? +f.distance / f.duration : null,
      };
      const [saved] = await q(supabase.from('activities').insert({ ...a, ...trainingLoad(a, athlete) }).select());
      await q(supabase.from('workouts').update({ activity_id: saved.id, log: w.log }).eq('id', w.id));
      onDone(saved);
    } catch (e) { setErr(e.message); }
  }
  return (
    <div className="panel stack">
      <div className="panel-head"><h3>Mark complete</h3><span className="small muted">Or upload the watch file from the calendar and it links automatically.</span></div>
      <div className="grid3">
        <label>Time (h:mm:ss)<ClockInput label="Actual time" placeholder="45:00" value={f.duration} onChange={v => set({ duration: v })} /></label>
        {!LIFTS.includes(sport) && <label>Distance<DistanceInput label="Actual distance" meters={f.distance} unit={sport === 'swim' ? 'yd' : 'mi'} onChange={m => set({ distance: m })} /></label>}
        <label>RPE (1–10)<input type="number" min="1" max="10" value={f.rpe} onChange={e => set({ rpe: e.target.value })} /></label>
        <label>Avg HR<input type="number" value={f.avg_hr} onChange={e => set({ avg_hr: e.target.value })} /></label>
        {!LIFTS.includes(sport) && <label>Avg power (W)<input type="number" value={f.avg_power} onChange={e => set({ avg_power: e.target.value })} /></label>}
      </div>
      <label>How it felt<textarea rows={2} value={f.notes} onChange={e => set({ notes: e.target.value })} /></label>
      {err && <p className="err">{err}</p>}
      <div className="row gap">
        <button className="btn red" onClick={submit}>Mark complete</button>
        {LIFTS.includes(sport) && <button className="btn" onClick={() => saveLog().then(() => setErr(null))}>Save sets only</button>}
      </div>
    </div>
  );
}

