import { useEffect, useState } from 'react';
import { db, q } from './db.js';
import { pmc, fmtDuration, fmtDistance, fmtSpeedFor, PEAK_WINDOWS } from './metrics.js';
import * as D from './dates.js';

const BACK = 180, AHEAD = 21, WEEKS = 12;
const SPORT_COLORS = { swim: '#0B6FC4', bike: '#B45309', run: '#C8102A', strength: '#0F766E', mobility: '#4D7C0F', other: '#A1A1AA' };
const PEAK_LABELS = { 5: '5s', 15: '15s', 30: '30s', 60: '1m', 300: '5m', 600: '10m', 1200: '20m', 1800: '30m', 3600: '60m' };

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
      q(db.from('activities').select('date, sport, duration_s, distance_m, tss, peaks').eq('athlete_id', athlete.id).gte('date', from).lte('date', t)),
      q(db.from('workouts').select('date, planned_tss').eq('athlete_id', athlete.id).gt('date', t).lte('date', to)),
    ]).then(([a, p]) => { setActs(a); setPlan(p); }).catch(e => setErr(e.message));
  }, [athlete.id]);

  if (err) return <p className="err">{err}</p>;
  if (!acts) return <p className="muted">Loading…</p>;

  const daily = {};
  for (const a of acts) daily[a.date] = (daily[a.date] || 0) + (a.tss || 0);
  for (const w of plan) daily[w.date] = (daily[w.date] || 0) + (+w.planned_tss || 0);
  const rows = pmc(daily, from, to).slice(90);
  const byDate = Object.fromEntries(rows.map(r => [r.date, r]));
  const now = byDate[t] || rows.at(-1), weekAgo = byDate[D.addDays(t, -7)];
  const last = n => acts.filter(a => a.date > D.addDays(t, -n));
  const sum = (xs, k) => xs.reduce((s, a) => s + (a[k] || 0), 0);
  const missingTss = acts.filter(a => a.tss == null).length;
  const weeks = Array.from({ length: WEEKS }, (_, i) => D.addDays(D.monday(t), -7 * (WEEKS - 1 - i)));

  return (
    <section>
      <div className="toolbar"><div><h1>Dashboard</h1><p className="sub">{athlete.full_name}</p></div></div>
      <div className="kpis" style={{ marginBottom: 12 }}>
        <Kpi c="ctl" k="Fitness (CTL)" v={Math.round(now.ctl)} />
        <Kpi c="atl" k="Fatigue (ATL)" v={Math.round(now.atl)} />
        <Kpi c="tsb" k="Form (TSB)" v={Math.round(now.tsb)} />
        <Kpi k="Ramp / week" v={weekAgo ? (now.ctl - weekAgo.ctl).toFixed(1) : '—'} />
        <Kpi k="TSS, 7 days" v={Math.round(sum(last(7), 'tss'))} />
        <Kpi k="Hours, 7 days" v={(sum(last(7), 'duration_s') / 3600).toFixed(1)} />
        <Kpi k="Hours, 28 days" v={(sum(last(28), 'duration_s') / 3600).toFixed(1)} />
        <Kpi k="Sessions, 28 days" v={last(28).length} />
      </div>
      <PmcChart rows={rows} today={t} />
      {missingTss > 0 && <p className="small muted" style={{ margin: '6px 2px 0' }}>{missingTss} {missingTss === 1 ? 'activity has' : 'activities have'} no TSS. Add thresholds in Settings, then open the activity and press Recalculate TSS.</p>}

      <div className="grid2" style={{ marginTop: 12 }}>
        <WeeklyBars acts={acts} weeks={weeks} />
        <PowerCurve acts={acts} today={t} />
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <div className="panel-head"><h2>Weekly totals</h2></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Week of</th><th>Swim</th><th>Bike</th><th>Run</th><th>Strength</th><th>Time</th><th>TSS</th><th>CTL</th><th>TSB</th></tr></thead>
          <tbody>{[...weeks].reverse().map(wk => {
            const xs = acts.filter(a => a.date >= wk && a.date <= D.addDays(wk, 6));
            const dist = s => { const ys = xs.filter(a => a.sport === s); return ys.length ? `${fmtDistance(s, sum(ys, 'distance_m'))} · ${fmtDuration(sum(ys, 'duration_s'))}` : '—'; };
            const end = byDate[D.addDays(wk, 6)] || now;
            return (
              <tr key={wk}><td>{D.label(wk, { month: 'short', day: 'numeric' })}</td>
                <td>{dist('swim')}</td><td>{dist('bike')}</td><td>{dist('run')}</td>
                <td>{xs.filter(a => a.sport === 'strength').length || '—'}</td>
                <td>{fmtDuration(sum(xs, 'duration_s')) || '0:00'}</td><td>{Math.round(sum(xs, 'tss'))}</td>
                <td>{Math.round(end.ctl)}</td><td>{Math.round(end.tsb)}</td></tr>
            );
          })}</tbody>
        </table></div>
      </div>
    </section>
  );
}

const Kpi = ({ k, v, c = '' }) => <div className={`kpi big ${c}`}><span>{k}</span><b>{v}</b></div>;

function PmcChart({ rows, today }) {
  const W = 1000, H = 260, pl = 34, pr = 10, pt = 10, pb = 22;
  const maxV = Math.max(40, ...rows.map(r => Math.max(r.ctl, r.atl, Math.min(r.tss, 250))));
  const minV = Math.min(-30, ...rows.map(r => r.tsb));
  const x = i => pl + (i / (rows.length - 1)) * (W - pl - pr);
  const y = v => pt + (1 - (v - minV) / (maxV - minV)) * (H - pt - pb);
  const line = k => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('');
  const ti = rows.findIndex(r => r.date === today);
  const ticks = [minV, 0, maxV / 2, maxV].map(Math.round);
  const months = rows.map((r, i) => [r, i]).filter(([r]) => r.date.endsWith('-01'));
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <div className="panel-head"><h2>Performance management</h2>
        <div className="legend" style={{ margin: 0 }}>
          <span><i style={{ '--k': '#2563EB' }} />Fitness</span><span><i style={{ '--k': '#DB2777' }} />Fatigue</span>
          <span><i style={{ '--k': '#EA7317' }} />Form</span><span><i style={{ '--k': '#C4C4C8' }} />Daily TSS</span>
          <span className="faint">Shaded area uses planned TSS</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Fitness, fatigue and form over time">
        {ticks.map(v => <g key={v}><line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="#EDEDEB" /><text x={pl - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {months.map(([r, i]) => <text key={r.date} x={x(i)} y={H - 6} textAnchor="middle">{D.label(r.date, { month: 'short' })}</text>)}
        {rows.map((r, i) => r.tss > 0 && <rect key={i} x={x(i) - 1.5} y={y(Math.min(r.tss, maxV))} width="3" height={Math.max(0, y(0) - y(Math.min(r.tss, maxV)))} fill="#D9D9DC" />)}
        <path d={line('tsb')} fill="none" stroke="#EA7317" strokeWidth="1.8" />
        <path d={line('atl')} fill="none" stroke="#DB2777" strokeWidth="1.6" opacity=".85" />
        <path d={line('ctl')} fill="none" stroke="#2563EB" strokeWidth="2.6" />
        {ti > 0 && <>
          <rect x={x(ti)} y={pt} width={W - pr - x(ti)} height={H - pt - pb} fill="#F4F4F2" opacity=".6" />
          <line x1={x(ti)} x2={x(ti)} y1={pt} y2={H - pb} stroke="#0B0B0C" strokeDasharray="3 3" />
          <text x={x(ti) + 4} y={pt + 12}>Today</text>
        </>}
      </svg>
    </figure>
  );
}

function WeeklyBars({ acts, weeks }) {
  const data = weeks.map(wk => {
    const xs = acts.filter(a => a.date >= wk && a.date <= D.addDays(wk, 6));
    const by = {};
    for (const a of xs) by[a.sport] = (by[a.sport] || 0) + (a.duration_s || 0) / 3600;
    return { wk, by, total: Object.values(by).reduce((s, v) => s + v, 0) };
  });
  const max = Math.max(1, ...data.map(d => d.total));
  const W = 600, H = 220, pb = 22, bw = (W / data.length) * 0.66;
  return (
    <div className="chart">
      <div className="panel-head"><h2>Weekly hours</h2>
        <div className="legend" style={{ margin: 0 }}>{['swim', 'bike', 'run', 'strength'].map(s => <span key={s}><i style={{ '--k': SPORT_COLORS[s] }} />{s}</span>)}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weekly training hours by sport">
        {data.map((d, i) => {
          let y0 = H - pb;
          const cx = (i + 0.5) * (W / data.length);
          return <g key={d.wk}>
            {Object.entries(d.by).map(([s, h]) => {
              const hgt = (h / max) * (H - pb - 18);
              y0 -= hgt;
              return <rect key={s} x={cx - bw / 2} y={y0} width={bw} height={hgt} fill={SPORT_COLORS[s] || SPORT_COLORS.other} rx="2"><title>{`${s} ${h.toFixed(1)} h`}</title></rect>;
            })}
            {d.total > 0 && <text x={cx} y={y0 - 4} textAnchor="middle">{d.total.toFixed(1)}</text>}
            <text x={cx} y={H - 6} textAnchor="middle">{D.label(d.wk, { month: 'numeric', day: 'numeric' })}</text>
          </g>;
        })}
      </svg>
    </div>
  );
}

function PowerCurve({ acts, today }) {
  const [kind, setKind] = useState('power');
  const best = since => {
    const out = {};
    for (const a of acts) {
      if (a.date < since || !a.peaks?.[kind]) continue;
      if (kind === 'speed' && a.sport !== 'run') continue;
      for (const [w, v] of Object.entries(a.peaks[kind])) if (v > (out[w] || 0)) out[w] = v;
    }
    return out;
  };
  const recent = best(D.addDays(today, -42)), all = best('0000');
  const wins = PEAK_WINDOWS.filter(w => all[w]);
  const fmt = v => (kind === 'speed' ? fmtSpeedFor('run', v) : `${Math.round(v)}${kind === 'power' ? ' W' : ''}`);
  return (
    <div className="panel">
      <div className="panel-head"><h2>Peak curve</h2>
        <div className="seg">{[['power', 'Power'], ['hr', 'HR'], ['speed', 'Run pace']].map(([k, l]) =>
          <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
      </div>
      {wins.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Duration</th><th>Last 6 weeks</th><th>Best in range</th></tr></thead>
          <tbody>{wins.map(w => <tr key={w}><td>{PEAK_LABELS[w]}</td><td>{recent[w] ? fmt(recent[w]) : '—'}</td><td><b>{fmt(all[w])}</b></td></tr>)}</tbody>
        </table></div>
      ) : <p className="muted small">Upload files with {kind === 'power' ? 'power' : kind === 'hr' ? 'heart rate' : 'GPS pace'} data to see peak efforts.</p>}
    </div>
  );
}
