import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase, q } from './supabase.js';
import { trainingLoad, compliance, fmtDuration, fmtDistance, fmtSpeedFor, pmc } from './metrics.js';
import * as D from './dates.js';
import WorkoutModal from './WorkoutModal.jsx';
import ActivityModal from './ActivityModal.jsx';

const cap = s => s[0].toUpperCase() + s.slice(1);
const LIST = 'id, athlete_id, date, sport, title, duration_s, distance_m, tss, intensity, avg_hr, avg_power, np, avg_speed, source, rpe';

// Upload files, compute load with the athlete's thresholds, skip duplicates, and attach each to that day's plan.
export async function uploadFiles(files, athlete) {
  const { parseFile } = await import('./parse.js'); // the FIT decoder is large, so load it only when uploading
  const results = [];
  for (const file of files) {
    try {
      for (const a of await parseFile(file)) {
        if (a.start_time) {
          const dup = await q(supabase.from('activities').select('id').eq('athlete_id', athlete.id).eq('start_time', a.start_time));
          if (dup.length) { results.push(`${file.name}: already uploaded`); continue; }
        }
        const row = { ...a, ...trainingLoad(a, athlete), athlete_id: athlete.id, source: 'file' };
        const [saved] = await q(supabase.from('activities').insert(row).select('id, date, sport'));
        const open = await q(supabase.from('workouts').select('id, sport').eq('athlete_id', athlete.id)
          .eq('date', saved.date).is('activity_id', null));
        const match = open.find(w => w.sport === saved.sport) || open.find(w => w.sport === 'brick' && ['bike', 'run'].includes(saved.sport));
        if (match) await q(supabase.from('workouts').update({ activity_id: saved.id }).eq('id', match.id));
        results.push(`${file.name}: ${a.sport} ${fmtDuration(a.duration_s)}${match ? ', matched to plan' : ''}`);
      }
    } catch (e) { results.push(`${file.name}: ${e.message}`); }
  }
  return results;
}

export default function Calendar({ me, athlete }) {
  const [weeks, setWeeks] = useState(() => +localStorage.getItem('cal-weeks') || 4);
  const [start, setStart] = useState(D.addDays(D.monday(D.today()), -7));
  const [data, setData] = useState({ workouts: [], activities: [], history: [] });
  const [open, setOpen] = useState(null); // { kind: 'workout' | 'activity', item }
  const [status, setStatus] = useState(null);
  const fileRef = useRef();
  const end = D.addDays(start, weeks * 7 - 1);
  const histFrom = D.addDays(start, -120); // fitness needs history before the visible weeks

  const load = useCallback(async () => {
    const [workouts, activities, history] = await Promise.all([
      q(supabase.from('workouts').select('*').eq('athlete_id', athlete.id).gte('date', start).lte('date', end)),
      q(supabase.from('activities').select(LIST).eq('athlete_id', athlete.id).gte('date', start).lte('date', end)),
      q(supabase.from('activities').select('date, tss').eq('athlete_id', athlete.id).gte('date', histFrom).lt('date', start)),
    ]);
    setData({ workouts, activities, history });
  }, [athlete.id, start, end, histFrom]);
  useEffect(() => { load().catch(e => setStatus([e.message])); }, [load]);
  useEffect(() => localStorage.setItem('cal-weeks', weeks), [weeks]);

  async function onFiles(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    setStatus([`Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`]);
    setStatus(await uploadFiles(files, athlete));
    load();
  }

  const t = D.today();
  const linked = new Set(data.workouts.map(w => w.activity_id).filter(Boolean));
  const actById = Object.fromEntries(data.activities.map(a => [a.id, a]));
  // Fitness through the visible range: completed TSS up to today, planned TSS after.
  const daily = {};
  for (const a of [...data.history, ...data.activities]) daily[a.date] = (daily[a.date] || 0) + (a.tss || 0);
  for (const w of data.workouts) if (w.date > t) daily[w.date] = (daily[w.date] || 0) + (w.planned_tss || 0);
  const fit = Object.fromEntries(pmc(daily, histFrom, end).map(r => [r.date, r]));
  const now = fit[t];

  return (
    <section>
      <div className="toolbar">
        <div>
          <h1>{athlete.id === me.id ? 'My calendar' : athlete.full_name}</h1>
          <p className="sub">{D.label(start, { month: 'short', day: 'numeric' })} – {D.label(end, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
        </div>
        {now && (
          <div className="kpis">
            <div className="kpi"><span>Fitness</span><b>{Math.round(now.ctl)}</b></div>
            <div className="kpi"><span>Fatigue</span><b>{Math.round(now.atl)}</b></div>
            <div className="kpi"><span>Form</span><b>{Math.round(now.tsb)}</b></div>
          </div>
        )}
        <div className="row gap">
          <div className="seg" aria-label="Weeks shown">
            {[1, 2, 4, 6].map(n => <button key={n} className={weeks === n ? 'on' : ''} onClick={() => setWeeks(n)}>{n}w</button>)}
          </div>
          <div className="seg">
            <button onClick={() => setStart(D.addDays(start, -7))} aria-label="Previous week">‹</button>
            <button onClick={() => setStart(D.addDays(D.monday(t), weeks > 2 ? -7 : 0))}>Today</button>
            <button onClick={() => setStart(D.addDays(start, 7))} aria-label="Next week">›</button>
          </div>
          <button className="btn red" onClick={() => fileRef.current.click()}>Upload files</button>
          <input ref={fileRef} type="file" multiple accept=".fit,.gpx,.tcx" hidden onChange={onFiles} />
        </div>
      </div>
      {status && <div className="notice" role="status">{status.map((s, i) => <div key={i}>{s}</div>)}
        <div><button className="link" onClick={() => setStatus(null)}>Dismiss</button></div></div>}

      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Week'].map(d => <div key={d} className="cal-head">{d}</div>)}
        {Array.from({ length: weeks }, (_, w) => {
          const days = Array.from({ length: 7 }, (_, i) => D.addDays(start, w * 7 + i));
          const inWeek = x => x.date >= days[0] && x.date <= days[6];
          return [
            ...days.map(day => (
              <div key={day} className={`day${day === t ? ' today' : ''}${day < t ? ' past' : ''}`}>
                <div className="day-top">
                  <span className="day-num"><span className="wd">{D.label(day, { weekday: 'short' })} </span>{D.label(day, day.endsWith('-01') || (w === 0 && day === days[0]) ? { month: 'short', day: 'numeric' } : { day: 'numeric' })}</span>
                  <button className="icon-btn add" aria-label={`Add workout on ${D.label(day)}`}
                    onClick={() => setOpen({ kind: 'workout', item: { athlete_id: athlete.id, date: day, sport: 'run', steps: [], exercises: [] } })}>+</button>
                </div>
                {data.workouts.filter(x => x.date === day).map(x => (
                  <PlannedChip key={x.id} w={x} act={actById[x.activity_id]} today={t} onClick={() => setOpen({ kind: 'workout', item: x })} />
                ))}
                {data.activities.filter(a => a.date === day && !linked.has(a.id)).map(a => (
                  <button key={a.id} className={`chip ${a.sport} c-unplanned`} onClick={() => setOpen({ kind: 'activity', item: a })}>
                    <span className="top"><i className="dot" />{cap(a.sport)}<i className="status" /></span>
                    <span className="title">{a.title}</span>
                    <ActualLine a={a} />
                  </button>
                ))}
              </div>
            )),
            <WeekSummary key={`w${w}`} acts={data.activities.filter(inWeek)} plan={data.workouts.filter(inWeek)} fit={fit[days[6]]} />,
          ];
        })}
      </div>
      <div className="legend">
        <span><i style={{ '--k': 'var(--good)' }} />On plan</span><span><i style={{ '--k': 'var(--partial)' }} />Partly</span>
        <span><i style={{ '--k': 'var(--bad)' }} />Missed or way off</span><span><i style={{ '--k': 'var(--line-2)' }} />Planned</span>
        <span><i style={{ '--k': 'var(--ink)' }} />Unplanned</span>
      </div>

      {open?.kind === 'workout' && <WorkoutModal me={me} athlete={athlete} workout={open.item}
        onClose={() => setOpen(null)} onSaved={load}
        onOpenActivity={a => setOpen({ kind: 'activity', item: a })} />}
      {open?.kind === 'activity' && <ActivityModal me={me} athlete={athlete} activityId={open.item.id}
        onClose={() => setOpen(null)} onSaved={load} />}
    </section>
  );
}

function ActualLine({ a }) {
  const bits = [fmtDuration(a.duration_s), a.distance_m && fmtDistance(a.sport, a.distance_m), a.tss != null && `${Math.round(a.tss)} TSS`];
  const extra = [a.np ? `${a.np}W NP` : a.avg_power ? `${a.avg_power}W` : a.sport !== 'bike' && fmtSpeedFor(a.sport, a.avg_speed), a.avg_hr && `${a.avg_hr} bpm`, a.rpe && `RPE ${a.rpe}`];
  return <>
    <span className="m"><b>{bits.filter(Boolean).join(' · ')}</b></span>
    {extra.some(Boolean) && <span className="m">{extra.filter(Boolean).join(' · ')}</span>}
  </>;
}

function PlannedChip({ w, act, today, onClick }) {
  const lifts = w.exercises?.length;
  const sets = lifts ? w.exercises.reduce((n, x) => n + (parseInt(x.sets, 10) || 0), 0) : 0;
  const plan = [w.planned_duration_min && fmtDuration(w.planned_duration_min * 60), w.planned_distance_m && fmtDistance(w.sport === 'brick' ? 'bike' : w.sport, w.planned_distance_m),
    w.planned_tss && `${w.planned_tss} TSS`, lifts && `${lifts} lifts · ${sets} sets`].filter(Boolean).join(' · ');
  return (
    <button className={`chip ${w.sport} c-${compliance(w, act, today)}`} onClick={onClick}>
      <span className="top"><i className="dot" />{cap(w.sport)}<i className="status" /></span>
      <span className="title">{w.title}</span>
      {act ? <ActualLine a={act} /> : plan && <span className="m">Plan: {plan}</span>}
      {act && plan && <span className="m faint">Plan: {plan}</span>}
    </button>
  );
}

function WeekSummary({ acts, plan, fit }) {
  const secs = xs => xs.reduce((t, a) => t + (a.duration_s || 0), 0);
  const tss = Math.round(acts.reduce((t, a) => t + (a.tss || 0), 0));
  const plannedTss = Math.round(plan.reduce((t, w) => t + (+w.planned_tss || 0), 0));
  const plannedSec = plan.reduce((t, w) => t + (+w.planned_duration_min || 0) * 60, 0);
  const done = plan.filter(w => w.activity_id).length;
  const pct = plannedSec ? Math.min(100, Math.round((secs(acts) / plannedSec) * 100)) : 0;
  return (
    <div className="day week">
      <div className="wk-row"><span>Time</span><b>{fmtDuration(secs(acts)) || '0:00'}{plannedSec > 0 && <span> / {fmtDuration(plannedSec)}</span>}</b></div>
      {plannedSec > 0 && <div className="bar" aria-label={`${pct}% of planned time`}><i style={{ width: `${pct}%` }} /></div>}
      <div className="wk-row"><span>TSS</span><b>{tss}{plannedTss > 0 && <span> / {plannedTss}</span>}</b></div>
      {plan.length > 0 && <div className="wk-row"><span>Workouts done</span><b>{done} / {plan.length}</b></div>}
      {['swim', 'bike', 'run', 'strength'].map(s => {
        const xs = acts.filter(a => a.sport === s);
        if (!xs.length) return null;
        return <div key={s} className={`wk-row ${s}`}><span className="wk-sport">{cap(s)}</span>
          <b>{s === 'strength' ? `${xs.length}x` : fmtDistance(s, xs.reduce((t, a) => t + (a.distance_m || 0), 0))} · {fmtDuration(secs(xs))}</b></div>;
      })}
      {fit && <div className="wk-row" style={{ marginTop: 'auto' }}><span>CTL / ATL / TSB</span><b>{Math.round(fit.ctl)} / {Math.round(fit.atl)} / {Math.round(fit.tsb)}</b></div>}
    </div>
  );
}
