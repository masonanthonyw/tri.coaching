import { useEffect, useState } from 'react';
import { supabase, q } from './supabase.js';
import { pmc, fmtDuration, fmtDistance } from './metrics.js';
import * as D from './dates.js';

const BACK = 180, AHEAD = 21;

export default function Dashboard({ athlete }) {
  const [acts, setActs] = useState(null);
  const [plan, setPlan] = useState([]);
  const [err, setErr] = useState(null);
  const t = D.today();
  // CTL needs ~6 weeks to warm up, so load extra history before the visible range.
  const from = D.addDays(t, -BACK - 90), to = D.addDays(t, AHEAD);

  useEffect(() => {
    setActs(null);
    Promise.all([
      q(supabase.from('activities').select('date, sport, duration_s, distance_m, tss').eq('athlete_id', athlete.id).gte('date', from).lte('date', t)),
      q(supabase.from('workouts').select('date, planned_tss').eq('athlete_id', athlete.id).gt('date', t).lte('date', to)),
    ]).then(([a, p]) => { setActs(a); setPlan(p); }).catch(e => setErr(e.message));
  }, [athlete.id]);

  if (err) return <p className="err">{err}</p>;
  if (!acts) return <p className="muted">Loading…</p>;

  const daily = {};
  for (const a of acts) daily[a.date] = (daily[a.date] || 0) + (a.tss || 0);
  for (const w of plan) daily[w.date] = (daily[w.date] || 0) + (w.planned_tss || 0);
  const rows = pmc(daily, from, to).slice(90);
  const now = rows.find(r => r.date === t) || rows.at(-1);
  const missingTss = acts.filter(a => a.tss == null).length;

  const weeks = Array.from({ length: 8 }, (_, i) => D.addDays(D.monday(t), -7 * i));
  return (
    <section>
      <div className="toolbar"><h1>Fitness</h1></div>
      <div className="stats big">
        <div className="stat"><span>Fitness (CTL)</span><b>{Math.round(now.ctl)}</b></div>
        <div className="stat"><span>Fatigue (ATL)</span><b>{Math.round(now.atl)}</b></div>
        <div className="stat"><span>Form (TSB)</span><b>{Math.round(now.tsb)}</b></div>
      </div>
      <PmcChart rows={rows} today={t} />
      {missingTss > 0 && <p className="muted">{missingTss} {missingTss === 1 ? 'activity has' : 'activities have'} no TSS. Add thresholds (FTP, threshold pace, CSS or LTHR) in Settings, then open an activity and press Recalculate TSS.</p>}

      <h2>Weekly totals</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Week of</th><th>Swim</th><th>Bike</th><th>Run</th><th>Time</th><th>TSS</th></tr></thead>
        <tbody>{weeks.map(wk => {
          const xs = acts.filter(a => a.date >= wk && a.date <= D.addDays(wk, 6));
          const dist = s => fmtDistance(s, xs.filter(a => a.sport === s).reduce((n, a) => n + (a.distance_m || 0), 0));
          return (
            <tr key={wk}><td>{D.label(wk, { month: 'short', day: 'numeric' })}</td>
              <td>{dist('swim')}</td><td>{dist('bike')}</td><td>{dist('run')}</td>
              <td>{fmtDuration(xs.reduce((n, a) => n + (a.duration_s || 0), 0))}</td>
              <td>{Math.round(xs.reduce((n, a) => n + (a.tss || 0), 0))}</td></tr>
          );
        })}</tbody>
      </table></div>
    </section>
  );
}

function PmcChart({ rows, today }) {
  const W = 900, H = 260, pad = 30;
  const maxV = Math.max(50, ...rows.map(r => Math.max(r.ctl, r.atl)));
  const minV = Math.min(-30, ...rows.map(r => r.tsb));
  const x = i => pad + (i / (rows.length - 1)) * (W - pad * 2);
  const y = v => H - pad - ((v - minV) / (maxV - minV)) * (H - pad * 2);
  const line = k => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r[k])}`).join('');
  const ti = rows.findIndex(r => r.date === today);
  return (
    <figure className="chart pmc">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Performance management chart: fitness, fatigue and form over time">
        <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="#D1D5DB" />
        {ti > 0 && <><line x1={x(ti)} x2={x(ti)} y1={pad} y2={H - pad} stroke="#0B0B0C" strokeDasharray="4 4" />
          <text x={x(ti) + 4} y={pad + 10} fontSize="11">Today</text></>}
        {rows.map((r, i) => r.tss > 0 && <circle key={i} cx={x(i)} cy={y(Math.min(r.tss, maxV))} r="1.8" fill="#9CA3AF" />)}
        <path d={line('tsb')} fill="none" stroke="#E58A00" strokeWidth="2" />
        <path d={line('atl')} fill="none" stroke="#D8132B" strokeWidth="2" />
        <path d={line('ctl')} fill="none" stroke="#1E6FD8" strokeWidth="3" />
        <text x={pad} y={H - 8} fontSize="11">{D.label(rows[0].date, { month: 'short', day: 'numeric' })}</text>
        <text x={W - pad} y={H - 8} fontSize="11" textAnchor="end">{D.label(rows.at(-1).date, { month: 'short', day: 'numeric' })}</text>
      </svg>
      <figcaption className="legend">
        <span style={{ '--k': '#1E6FD8' }}>Fitness (CTL)</span><span style={{ '--k': '#D8132B' }}>Fatigue (ATL)</span>
        <span style={{ '--k': '#E58A00' }}>Form (TSB)</span><span style={{ '--k': '#9CA3AF' }}>Daily TSS</span>
        <span className="muted">Right of today uses planned TSS</span>
      </figcaption>
    </figure>
  );
}
