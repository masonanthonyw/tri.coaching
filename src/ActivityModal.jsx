import { useEffect, useState } from 'react';
import { supabase, q } from './supabase.js';
import { trainingLoad, fmtDuration, fmtDistance, fmtSpeedFor } from './metrics.js';
import { Modal, Comments } from './ui.jsx';

const SERIES = [['hr', 1, 'Heart rate', 'bpm', '#D8132B'], ['power', 2, 'Power', 'W', '#E58A00'],
  ['speed', 3, 'Speed', '', '#1E6FD8'], ['alt', 4, 'Elevation', 'ft', '#6B7280']];

export default function ActivityModal({ me, athlete, activityId, onClose, onSaved }) {
  const [a, setA] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    q(supabase.from('activities').select('*').eq('id', activityId).single()).then(setA).catch(e => setErr(e.message));
  }, [activityId]);
  if (!a) return <Modal title="Activity" onClose={onClose}>{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</Modal>;

  const run = a.sport === 'run';
  // FIT stores running cadence per leg; double it to steps per minute.
  const cadence = a.avg_cadence ? `${run ? a.avg_cadence * 2 : a.avg_cadence} ${run ? 'spm' : a.sport === 'swim' ? 'spm' : 'rpm'}` : null;
  const stats = [
    ['Duration', fmtDuration(a.duration_s)], ['Distance', fmtDistance(a.sport, a.distance_m)],
    [a.sport === 'bike' ? 'Avg speed' : 'Avg pace', fmtSpeedFor(a.sport, a.avg_speed)],
    ['TSS', a.tss != null ? `${Math.round(a.tss)} (${a.tss_method})` : '—'], ['IF', a.intensity ?? '—'],
    ['Avg power', a.avg_power ? `${a.avg_power} W` : null], ['Normalized power', a.np ? `${a.np} W` : null],
    ['Max power', a.max_power ? `${a.max_power} W` : null],
    ['Avg HR', a.avg_hr ? `${a.avg_hr} bpm` : null], ['Max HR', a.max_hr ? `${a.max_hr} bpm` : null],
    ['Cadence', cadence], ['Elevation gain', a.elev_gain_m ? `${Math.round(a.elev_gain_m * 3.28084)} ft` : null],
  ].filter(([, v]) => v);

  async function saveNotes(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await q(supabase.from('activities').update({ title: f.get('title'), rpe: +f.get('rpe') || null, notes: f.get('notes') }).eq('id', a.id));
      onSaved(); setErr('Saved');
    } catch (e) { setErr(e.message); }
  }
  async function recalc() {
    const load = trainingLoad(a, athlete);
    await q(supabase.from('activities').update(load).eq('id', a.id));
    setA({ ...a, ...load }); onSaved();
  }
  async function remove() {
    if (!confirm('Delete this activity?')) return;
    await q(supabase.from('activities').delete().eq('id', a.id));
    onSaved(); onClose();
  }

  return (
    <Modal title={a.title} onClose={onClose}>
      <p className={`eyebrow ${a.sport}`}>{a.sport} · {new Date(a.start_time || a.date).toLocaleString()}</p>
      <div className="stats">{stats.map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b>{v}</b></div>)}</div>
      {a.samples?.length > 1 && <Chart samples={a.samples} sport={a.sport} />}
      {a.laps?.length > 1 && (
        <div className="table-wrap"><table>
          <thead><tr><th>Lap</th><th>Time</th><th>Distance</th><th>{a.sport === 'bike' ? 'Speed' : 'Pace'}</th><th>HR</th><th>Power</th></tr></thead>
          <tbody>{a.laps.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td>{fmtDuration(l.duration_s)}</td><td>{fmtDistance(a.sport, l.distance_m)}</td>
              <td>{fmtSpeedFor(a.sport, l.avg_speed)}</td><td>{l.avg_hr || ''}</td><td>{l.avg_power || ''}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <form onSubmit={saveNotes} className="stack">
        <div className="grid3">
          <label>Title<input name="title" defaultValue={a.title} /></label>
          <label>RPE (1–10)<input name="rpe" type="number" min="1" max="10" defaultValue={a.rpe ?? ''} /></label>
        </div>
        <label>How it felt<textarea name="notes" rows={3} defaultValue={a.notes ?? ''} /></label>
        {err && <p className={err === 'Saved' ? 'ok' : 'err'}>{err}</p>}
        <div className="row gap">
          <button className="btn red">Save</button>
          <button type="button" className="btn ghost" onClick={recalc}>Recalculate TSS</button>
          <button type="button" className="btn ghost" onClick={remove}>Delete</button>
        </div>
      </form>
      <Comments me={me} athleteId={a.athlete_id} activityId={a.id} />
    </Modal>
  );
}

function Chart({ samples, sport }) {
  const available = SERIES.filter(([, i]) => samples.some(s => s[i] != null));
  const [key, setKey] = useState(available[0]?.[0]);
  const def = available.find(s => s[0] === key) || available[0];
  if (!def) return null;
  const [, idx, name, unit, color] = def;
  const pts = samples.filter(s => s[idx] != null);
  const conv = v => (idx === 4 ? v * 3.28084 : v);
  const vals = pts.map(s => conv(s[idx]));
  const lo = Math.min(...vals), hi = Math.max(...vals), tMax = pts.at(-1)[0] || 1;
  const W = 800, H = 200;
  const path = pts.map((s, i) => `${i ? 'L' : 'M'}${(s[0] / tMax) * W},${H - ((vals[i] - lo) / (hi - lo || 1)) * (H - 10) - 5}`).join('');
  const avgV = vals.reduce((x, y) => x + y, 0) / vals.length;
  const show = v => (idx === 3 ? fmtSpeedFor(sport, v) : `${Math.round(v)} ${unit}`);
  return (
    <div className="chart">
      <div className="row gap">
        {available.map(([k, , n]) => <button key={k} className={`btn sm ${k === def[0] ? 'ink' : 'ghost'}`} onClick={() => setKey(k)}>{n}</button>)}
        <span className="muted">{name}: avg {show(avgV)} · max {show(hi)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${name} over time`}>
        <path d={path} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="row between muted"><span>0:00</span><span>{fmtDuration(tMax)}</span></div>
    </div>
  );
}
