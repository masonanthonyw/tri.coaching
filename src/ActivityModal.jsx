import { useEffect, useState } from 'react';
import { supabase, q } from './supabase.js';
import { trainingLoad, fmtDuration, fmtDistance, fmtSpeedFor, timeInZones, POWER_ZONES, HR_ZONES, PACE_ZONES, ZONE_COLORS, MILE } from './metrics.js';
import { Modal, Comments } from './ui.jsx';

// Sample layout: [t, hr, power, speed, altitude, cadence]
const SERIES = [['hr', 1, 'Heart rate', 'bpm', '#D8132B'], ['power', 2, 'Power', 'W', '#B45309'],
  ['speed', 3, 'Speed', '', '#0B6FC4'], ['cad', 5, 'Cadence', '', '#7C3AED'], ['alt', 4, 'Elevation', 'ft', '#52525B']];
const PEAK_LABELS = { 5: '5s', 15: '15s', 30: '30s', 60: '1m', 300: '5m', 600: '10m', 1200: '20m', 1800: '30m', 3600: '60m' };

export default function ActivityModal({ me, athlete, activityId, onClose, onSaved }) {
  const [a, setA] = useState(null);
  const [tab, setTab] = useState('summary');
  const [err, setErr] = useState(null);
  useEffect(() => {
    q(supabase.from('activities').select('*').eq('id', activityId).single()).then(setA).catch(e => setErr(e.message));
  }, [activityId]);
  if (!a) return <Modal title="Activity" onClose={onClose}>{err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>}</Modal>;

  const run = a.sport === 'run';
  const ftp = run ? athlete.run_ftp : athlete.ftp;
  // FIT stores running cadence per leg; double it to steps per minute.
  const cadMul = run ? 2 : 1;
  const vi = a.np && a.avg_power ? (a.np / a.avg_power).toFixed(2) : null;
  const ef = a.avg_hr ? (a.np ? (a.np / a.avg_hr).toFixed(2) : a.avg_speed ? ((a.avg_speed * 60) / a.avg_hr).toFixed(2) : null) : null;
  const stats = [
    ['Duration', fmtDuration(a.duration_s)], ['Distance', fmtDistance(a.sport, a.distance_m)],
    [a.sport === 'bike' ? 'Avg speed' : 'Avg pace', fmtSpeedFor(a.sport, a.avg_speed)],
    ['TSS', a.tss != null ? Math.round(a.tss) : null, a.tss_method && `from ${a.tss_method}`], ['IF', a.intensity],
    ['Avg power', a.avg_power && `${a.avg_power} W`], ['Normalized', a.np && `${a.np} W`], ['Max power', a.max_power && `${a.max_power} W`],
    ['Work', a.work_kj && `${a.work_kj} kJ`], ['VI', vi], ['% FTP', a.np && ftp ? `${Math.round((a.np / ftp) * 100)}%` : null],
    ['Avg HR', a.avg_hr && `${a.avg_hr} bpm`], ['Max HR', a.max_hr && `${a.max_hr} bpm`],
    ['EF', ef, a.np ? 'NP / HR' : 'm/min / HR'], ['HR drift', a.decoupling != null ? `${a.decoupling}%` : null, a.decoupling != null ? (a.decoupling <= 5 ? 'aerobically steady' : 'drifted') : ''],
    ['Cadence', a.avg_cadence && `${a.avg_cadence * cadMul} ${run ? 'spm' : 'rpm'}`],
    ['Elevation', a.elev_gain_m && `${Math.round(a.elev_gain_m * 3.28084)} ft`], ['RPE', a.rpe],
  ].filter(([, v]) => v != null && v !== '');

  const zoneSets = [
    a.samples?.some(s => s[2]) && ftp && ['Power zones', 2, ftp, POWER_ZONES],
    a.samples?.some(s => s[1]) && athlete.lthr && ['Heart rate zones', 1, athlete.lthr, HR_ZONES],
    run && a.samples?.some(s => s[3]) && athlete.run_threshold_pace && ['Pace zones', 3, MILE / athlete.run_threshold_pace, PACE_ZONES],
  ].filter(Boolean);
  const pk = a.peaks || {};
  const hasPeaks = ['power', 'hr', 'speed'].some(k => Object.keys(pk[k] || {}).length);

  async function saveNotes(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const patch = { title: f.get('title'), rpe: +f.get('rpe') || null, notes: f.get('notes') };
      const next = { ...a, ...patch };
      await q(supabase.from('activities').update({ ...patch, ...(a.tss == null || a.tss_method === 'rpe' ? trainingLoad(next, athlete) : {}) }).eq('id', a.id));
      setA(next); onSaved(); setErr('Saved');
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
    <Modal title={a.title} onClose={onClose} actions={<>
      <button className="btn sm" onClick={recalc}>Recalculate TSS</button>
      <button className="btn sm" onClick={remove}>Delete</button>
    </>}>
      <p className={`small ${a.sport}`} style={{ color: 'var(--sport)', fontWeight: 700 }}>
        {a.sport.toUpperCase()} · {new Date(a.start_time || a.date + 'T12:00').toLocaleString(undefined, { dateStyle: 'full', timeStyle: a.start_time ? 'short' : undefined })}
        {a.source === 'manual' && ' · entered by hand'}
      </p>
      <div className="tabs" role="tablist">
        {[['summary', 'Summary'], ['laps', `Laps${a.laps?.length ? ` (${a.laps.length})` : ''}`], ['comments', 'Comments']].map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'summary' && <>
        <div className="stats">{stats.map(([k, v, s]) => <div key={k} className="stat"><span>{k}</span><b>{v}</b>{s && <small>{s}</small>}</div>)}</div>
        {a.samples?.length > 1 && <Chart samples={a.samples} sport={a.sport} cadMul={cadMul} />}
        {(zoneSets.length > 0 || hasPeaks) && (
          <div className="grid2">
            {zoneSets.map(([title, idx, base, zones]) => <Zones key={title} title={title} secs={timeInZones(a.samples, idx, base, zones)} zones={zones} />)}
            {hasPeaks && <Peaks pk={pk} sport={a.sport} />}
          </div>
        )}
        <form onSubmit={saveNotes} className="panel stack">
          <div className="grid3">
            <label style={{ gridColumn: 'span 2' }}>Title<input name="title" defaultValue={a.title} /></label>
            <label>RPE (1–10)<input name="rpe" type="number" min="1" max="10" defaultValue={a.rpe ?? ''} /></label>
          </div>
          <label>How it felt<textarea name="notes" rows={2} defaultValue={a.notes ?? ''} /></label>
          {err && <p className={err === 'Saved' ? 'ok' : 'err'}>{err}</p>}
          <div><button className="btn red sm">Save notes</button></div>
        </form>
      </>}

      {tab === 'laps' && (a.laps?.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Lap</th><th>Time</th><th>Distance</th><th>{a.sport === 'bike' ? 'Speed' : 'Pace'}</th><th>Avg HR</th><th>Avg power</th><th>Cadence</th></tr></thead>
          <tbody>{a.laps.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td>{fmtDuration(l.duration_s)}</td><td>{fmtDistance(a.sport, l.distance_m)}</td>
              <td>{fmtSpeedFor(a.sport, l.avg_speed)}</td><td>{l.avg_hr || ''}</td><td>{l.avg_power ? `${l.avg_power} W` : ''}</td>
              <td>{l.avg_cadence ? l.avg_cadence * cadMul : ''}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <p className="muted">No laps in this file.</p>)}

      {tab === 'comments' && <Comments me={me} athleteId={a.athlete_id} activityId={a.id} />}
    </Modal>
  );
}

function Zones({ title, secs, zones }) {
  const total = secs.reduce((x, y) => x + y, 0) || 1;
  return (
    <div className="panel">
      <div className="panel-head"><h3>{title}</h3><span className="small muted">time in zone</span></div>
      <div className="zbars">{zones.map(([name], i) => (
        <div key={name} className="zbar">
          <span>{name}</span>
          <span className="track"><i style={{ width: `${(secs[i] / total) * 100}%`, background: ZONE_COLORS[i] }} /></span>
          <span>{fmtDuration(secs[i])}</span><span className="muted">{Math.round((secs[i] / total) * 100)}%</span>
        </div>
      ))}</div>
    </div>
  );
}

function Peaks({ pk, sport }) {
  const wins = Object.keys(PEAK_LABELS).filter(w => pk.power?.[w] || pk.hr?.[w] || pk.speed?.[w]);
  return (
    <div className="panel">
      <div className="panel-head"><h3>Peak efforts</h3><span className="small muted">best average</span></div>
      <div className="table-wrap" style={{ border: 0 }}><table>
        <thead><tr><th>Time</th>{pk.power?.[5] != null && <th>Power</th>}{pk.speed?.[5] != null && <th>{sport === 'bike' ? 'Speed' : 'Pace'}</th>}{pk.hr?.[5] != null && <th>HR</th>}</tr></thead>
        <tbody>{wins.map(w => (
          <tr key={w}><td>{PEAK_LABELS[w]}</td>
            {pk.power?.[5] != null && <td>{pk.power[w] ? `${Math.round(pk.power[w])} W` : ''}</td>}
            {pk.speed?.[5] != null && <td>{pk.speed[w] ? fmtSpeedFor(sport, pk.speed[w]) : ''}</td>}
            {pk.hr?.[5] != null && <td>{pk.hr[w] ? Math.round(pk.hr[w]) : ''}</td>}</tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

function Chart({ samples, sport, cadMul }) {
  const available = SERIES.filter(([, i]) => samples.some(s => s[i] != null && s[i] !== 0));
  const [on, setOn] = useState(() => available.slice(0, 2).map(s => s[0]));
  const [hover, setHover] = useState(null);
  const W = 1000, H = 240, tMax = samples.at(-1)[0] || 1;
  const conv = (idx, v) => (idx === 4 ? v * 3.28084 : idx === 5 ? v * cadMul : v);
  const show = (idx, v, unit) => (v == null ? '—' : idx === 3 ? fmtSpeedFor(sport, v) : `${Math.round(conv(idx, v))}${unit ? ' ' + unit : ''}`);
  const lines = available.filter(s => on.includes(s[0])).map(([k, idx, name, unit, color]) => {
    const vals = samples.map(s => (s[idx] == null ? null : conv(idx, s[idx])));
    const nums = vals.filter(v => v != null);
    const lo = Math.min(...nums), hi = Math.max(...nums);
    const d = samples.map((s, i) => vals[i] == null ? '' : `${i && vals[i - 1] != null ? 'L' : 'M'}${(s[0] / tMax) * W},${H - ((vals[i] - lo) / (hi - lo || 1)) * (H - 16) - 8}`).join('');
    const avg = nums.reduce((x, y) => x + y, 0) / nums.length;
    return { k, idx, name, unit, color, d, avg, hi };
  });
  function move(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * tMax;
    let best = 0;
    for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i][0] - t) < Math.abs(samples[best][0] - t)) best = i;
    setHover(best);
  }
  return (
    <div className="chart">
      <div className="row gap" style={{ marginBottom: 8 }}>
        {available.map(([k, , n, , c]) => (
          <button key={k} className={`btn sm ${on.includes(k) ? 'ink' : ''}`} onClick={() => setOn(on.includes(k) ? on.filter(x => x !== k) : [...on, k])}>
            <i className="dot" style={{ background: c }} />{n}</button>
        ))}
        <span className="grow" />
        <span className="small muted">{hover != null ? `${fmtDuration(samples[hover][0])} · ` + lines.map(l => `${l.name} ${show(l.idx, samples[hover][l.idx], l.unit)}`).join(' · ')
          : lines.map(l => `${l.name} avg ${show(l.idx, l.idx === 4 || l.idx === 5 ? l.avg / (l.idx === 4 ? 3.28084 : cadMul) : l.avg, l.unit)}`).join(' · ')}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: 240 }} role="img" aria-label="Activity chart"
        onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {lines.map(l => <path key={l.k} d={l.d} fill="none" stroke={l.color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" opacity=".9" />)}
        {hover != null && <line x1={(samples[hover][0] / tMax) * W} x2={(samples[hover][0] / tMax) * W} y1="0" y2={H} stroke="#0B0B0C" strokeWidth="1" vectorEffect="non-scaling-stroke" opacity=".4" />}
      </svg>
      <div className="row between small muted"><span>0:00</span><span>{fmtDuration(tMax)}</span></div>
    </div>
  );
}
