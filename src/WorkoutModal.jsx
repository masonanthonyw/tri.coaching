import { useEffect, useState } from 'react';
import { supabase, q } from './supabase.js';
import { plannedTss, fmtDuration, fmtPace, fmtDistance, compliance, MILE, YD100 } from './metrics.js';
import { Modal, Comments } from './ui.jsx';
import { SPORTS } from './Calendar.jsx';
import * as D from './dates.js';

const TARGETS = { power: '% FTP', pace: '% threshold pace', hr: '% LTHR', rpe: 'RPE 1–10' };

// Turn a % of threshold into the real number for this athlete.
export function targetText(step, sport, a) {
  const lo = +step.low || 0, hi = +step.high || lo;
  const range = (f, unit) => `${f(lo)}${hi !== lo ? `–${f(hi)}` : ''} ${unit}`;
  if (step.type === 'rpe') return range(x => x, 'RPE');
  if (step.type === 'hr') return a.lthr ? range(p => Math.round(a.lthr * p / 100), 'bpm') : '';
  if (step.type === 'power') {
    const ftp = sport === 'run' ? a.run_ftp : a.ftp;
    return ftp ? range(p => Math.round(ftp * p / 100), 'W') : '';
  }
  if (step.type === 'pace') {
    if (sport === 'swim' && a.swim_css) return range(p => fmtPace((YD100 / a.swim_css) * p / 100, YD100), '/100yd');
    if (a.run_threshold_pace) return range(p => fmtPace((MILE / a.run_threshold_pace) * p / 100), '/mi');
  }
  return '';
}

// RPE has no threshold; map 1–10 onto roughly 50–100% intensity for the planned TSS estimate.
const asPercent = st => st.type === 'rpe' ? { ...st, low: 45 + st.low * 5.5, high: 45 + (st.high || st.low) * 5.5 } : st;

const blankStep = { name: '', minutes: 10, type: 'power', low: 56, high: 75, reps: 1 };

export default function WorkoutModal({ me, athlete, workout, onClose, onSaved, onOpenActivity }) {
  const [w, setW] = useState({ title: '', description: '', ...workout, steps: workout.steps || [] });
  const [act, setAct] = useState(null);
  const [err, setErr] = useState(null);
  const isNew = !w.id;
  const set = k => e => setW({ ...w, [k]: e.target.value });
  const distUnit = w.sport === 'swim' ? 0.9144 : MILE;

  useEffect(() => {
    if (w.activity_id) q(supabase.from('activities').select('*').eq('id', w.activity_id).single()).then(setAct).catch(() => {});
  }, [w.activity_id]);

  // Steps with reps expand into the total; e.g. 5 x (4 min on + 2 min off).
  const flat = w.steps.flatMap(s => Array(Math.max(1, +s.reps || 1)).fill(s));
  const stepMinutes = flat.reduce((t, s) => t + (+s.minutes || 0), 0);
  const stepTss = flat.length ? plannedTss(flat.map(asPercent)) : null;

  function setStep(i, k, v) {
    const steps = w.steps.map((s, j) => (j === i ? { ...s, [k]: v } : s));
    setW({ ...w, steps });
  }

  async function save(e) {
    e.preventDefault();
    try {
      const row = {
        athlete_id: athlete.id, date: w.date, sport: w.sport, title: w.title.trim() || `${w.sport} workout`,
        description: w.description, steps: w.steps,
        planned_duration_min: stepMinutes || (+w.planned_duration_min || null),
        planned_distance_m: w.distance_input ? +w.distance_input * distUnit : w.planned_distance_m ?? null,
        planned_tss: stepTss ?? (+w.planned_tss || null),
      };
      if (isNew) await q(supabase.from('workouts').insert({ ...row, created_by: me.id }));
      else await q(supabase.from('workouts').update(row).eq('id', w.id));
      onSaved(); onClose();
    } catch (e) { setErr(e.message); }
  }
  async function remove() {
    if (!confirm('Delete this workout?')) return;
    await q(supabase.from('workouts').delete().eq('id', w.id)).catch(e => setErr(e.message));
    onSaved(); onClose();
  }
  async function duplicate() {
    const date = prompt('Copy to which date? (YYYY-MM-DD)', D.addDays(w.date, 7));
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const { id, activity_id, created_at, distance_input, ...rest } = w;
    await q(supabase.from('workouts').insert({ ...rest, date, created_by: me.id })).catch(e => setErr(e.message));
    onSaved(); onClose();
  }
  async function unlink() {
    await q(supabase.from('workouts').update({ activity_id: null }).eq('id', w.id));
    setW({ ...w, activity_id: null }); setAct(null); onSaved();
  }

  return (
    <Modal title={isNew ? 'New workout' : w.title} onClose={onClose}>
      <form onSubmit={save} className="stack">
        <div className="grid3">
          <label>Date<input type="date" value={w.date} onChange={set('date')} required /></label>
          <label>Sport<select value={w.sport} onChange={set('sport')}>{SPORTS.map(s => <option key={s}>{s}</option>)}</select></label>
          <label>Title<input value={w.title} onChange={set('title')} placeholder="e.g. 5 x 4 min VO2" /></label>
        </div>
        <label>Description / coach notes<textarea rows={3} value={w.description} onChange={set('description')} /></label>

        <div>
          <p className="eyebrow">Structure</p>
          {w.steps.length > 0 && (
            <div className="table-wrap"><table className="steps">
              <thead><tr><th>Step</th><th>Reps</th><th>Min</th><th>Target</th><th>Low</th><th>High</th><th>Means</th><th /></tr></thead>
              <tbody>{w.steps.map((s, i) => (
                <tr key={i}>
                  <td><input aria-label="Step name" value={s.name} onChange={e => setStep(i, 'name', e.target.value)} placeholder="Warm up" /></td>
                  <td><input aria-label="Reps" type="number" min="1" value={s.reps ?? 1} onChange={e => setStep(i, 'reps', e.target.value)} /></td>
                  <td><input aria-label="Minutes" type="number" min="0" step="0.5" value={s.minutes} onChange={e => setStep(i, 'minutes', e.target.value)} /></td>
                  <td><select aria-label="Target type" value={s.type} onChange={e => setStep(i, 'type', e.target.value)}>
                    {Object.entries(TARGETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td><input aria-label="Low" type="number" value={s.low} onChange={e => setStep(i, 'low', e.target.value)} /></td>
                  <td><input aria-label="High" type="number" value={s.high} onChange={e => setStep(i, 'high', e.target.value)} /></td>
                  <td className="muted">{targetText(s, w.sport, athlete)}</td>
                  <td><button type="button" className="link" onClick={() => setW({ ...w, steps: w.steps.filter((_, j) => j !== i) })}>Remove</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <button type="button" className="btn ghost sm" onClick={() => setW({ ...w, steps: [...w.steps, { ...blankStep }] })}>Add step</button>
        </div>

        <div className="grid3">
          {stepMinutes ? <div className="stat"><span>Planned time</span><b>{fmtDuration(stepMinutes * 60)}</b></div>
            : <label>Planned minutes<input type="number" min="0" value={w.planned_duration_min ?? ''} onChange={set('planned_duration_min')} /></label>}
          <label>Planned distance ({w.sport === 'swim' ? 'yd' : 'mi'})
            <input type="number" min="0" step="0.01" value={w.distance_input ?? (w.planned_distance_m ? +(w.planned_distance_m / distUnit).toFixed(2) : '')}
              onChange={set('distance_input')} /></label>
          {stepTss != null ? <div className="stat"><span>Planned TSS</span><b>{stepTss}</b></div>
            : <label>Planned TSS<input type="number" min="0" value={w.planned_tss ?? ''} onChange={set('planned_tss')} /></label>}
        </div>

        {err && <p className="err">{err}</p>}
        <div className="row gap">
          <button className="btn red">Save</button>
          {!isNew && <button type="button" className="btn ghost" onClick={duplicate}>Copy to date</button>}
          {!isNew && <button type="button" className="btn ghost" onClick={remove}>Delete</button>}
        </div>
      </form>

      {act && (
        <div className={`done-box c-${compliance(w, act, D.today())}`}>
          <p className="eyebrow">Completed</p>
          <p><b>{act.title}</b> · {fmtDuration(act.duration_s)} · {fmtDistance(act.sport, act.distance_m)}{act.tss ? ` · ${Math.round(act.tss)} TSS` : ''}</p>
          <div className="row gap">
            <button className="btn ink sm" onClick={() => onOpenActivity(act)}>Open activity</button>
            <button className="btn ghost sm" onClick={unlink}>Unlink</button>
          </div>
        </div>
      )}
      {!isNew && <Comments me={me} athleteId={athlete.id} workoutId={w.id} />}
    </Modal>
  );
}
