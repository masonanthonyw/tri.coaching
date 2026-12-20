import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase, q } from './supabase.js';
import { parseFile } from './parse.js';
import { trainingLoad, compliance, fmtDuration, fmtDistance } from './metrics.js';
import * as D from './dates.js';
import WorkoutModal from './WorkoutModal.jsx';
import ActivityModal from './ActivityModal.jsx';

export const SPORTS = ['swim', 'bike', 'run', 'brick', 'strength', 'other'];
const WEEKS = 4;

// Upload files, compute load with the athlete's thresholds, skip duplicates, and attach each to that day's plan.
export async function uploadFiles(files, athlete) {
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
  const [start, setStart] = useState(D.addDays(D.monday(D.today()), -7));
  const [data, setData] = useState({ workouts: [], activities: [] });
  const [open, setOpen] = useState(null); // { kind: 'workout' | 'activity', item }
  const [status, setStatus] = useState(null);
  const fileRef = useRef();
  const end = D.addDays(start, WEEKS * 7 - 1);

  const load = useCallback(async () => {
    const [workouts, activities] = await Promise.all([
      q(supabase.from('workouts').select('*').eq('athlete_id', athlete.id).gte('date', start).lte('date', end)),
      q(supabase.from('activities').select('id, athlete_id, date, sport, title, duration_s, distance_m, tss, avg_hr, avg_power, np, avg_speed')
        .eq('athlete_id', athlete.id).gte('date', start).lte('date', end)),
    ]);
    setData({ workouts, activities });
  }, [athlete.id, start, end]);
  useEffect(() => { load().catch(e => setStatus([e.message])); }, [load]);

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

  return (
    <section>
      <div className="toolbar">
        <h1>{athlete.id === me.id ? 'My calendar' : athlete.full_name}</h1>
        <div className="row gap">
          <button className="btn ghost sm" onClick={() => setStart(D.addDays(start, -7))} aria-label="Previous week">‹ Prev</button>
          <button className="btn ghost sm" onClick={() => setStart(D.addDays(D.monday(t), -7))}>Today</button>
          <button className="btn ghost sm" onClick={() => setStart(D.addDays(start, 7))} aria-label="Next week">Next ›</button>
          <button className="btn red sm" onClick={() => fileRef.current.click()}>Upload files</button>
          <input ref={fileRef} type="file" multiple accept=".fit,.gpx,.tcx" hidden onChange={onFiles} />
        </div>
      </div>
      {status && <div className="notice" role="status">{status.map((s, i) => <div key={i}>{s}</div>)}
        <button className="link" onClick={() => setStatus(null)}>Dismiss</button></div>}

      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Week'].map(d => <div key={d} className="cal-head">{d}</div>)}
        {Array.from({ length: WEEKS }, (_, w) => {
          const days = Array.from({ length: 7 }, (_, i) => D.addDays(start, w * 7 + i));
          const weekActs = data.activities.filter(a => a.date >= days[0] && a.date <= days[6]);
          const weekPlan = data.workouts.filter(x => x.date >= days[0] && x.date <= days[6]);
          return [
            ...days.map(day => (
              <div key={day} className={`day${day === t ? ' today' : ''}`}>
                <div className="day-top">
                  <span>{D.label(day)}</span>
                  <button className="add" aria-label={`Add workout on ${D.label(day)}`}
                    onClick={() => setOpen({ kind: 'workout', item: { athlete_id: athlete.id, date: day, sport: 'run', steps: [] } })}>+</button>
                </div>
                {data.workouts.filter(x => x.date === day).map(x => {
                  const act = actById[x.activity_id];
                  return (
                    <button key={x.id} className={`chip ${x.sport} c-${compliance(x, act, t)}`} onClick={() => setOpen({ kind: 'workout', item: x })}>
                      <b>{x.sport}</b> {x.title}
                      <small>{act ? `${fmtDuration(act.duration_s)}${act.tss ? ` · ${Math.round(act.tss)} TSS` : ''}`
                        : [x.planned_duration_min && `${x.planned_duration_min} min`, x.planned_tss && `${x.planned_tss} TSS`].filter(Boolean).join(' · ')}</small>
                    </button>
                  );
                })}
                {data.activities.filter(a => a.date === day && !linked.has(a.id)).map(a => (
                  <button key={a.id} className={`chip ${a.sport} c-unplanned`} onClick={() => setOpen({ kind: 'activity', item: a })}>
                    <b>{a.sport}</b> {a.title}
                    <small>{fmtDuration(a.duration_s)} · {fmtDistance(a.sport, a.distance_m)}{a.tss ? ` · ${Math.round(a.tss)} TSS` : ''}</small>
                  </button>
                ))}
              </div>
            )),
            <WeekSummary key={`w${w}`} acts={weekActs} plan={weekPlan} />,
          ];
        })}
      </div>
      <Legend />

      {open?.kind === 'workout' && <WorkoutModal me={me} athlete={athlete} workout={open.item}
        onClose={() => setOpen(null)} onSaved={load}
        onOpenActivity={a => setOpen({ kind: 'activity', item: a })} />}
      {open?.kind === 'activity' && <ActivityModal me={me} athlete={athlete} activityId={open.item.id}
        onClose={() => setOpen(null)} onSaved={load} />}
    </section>
  );
}

function WeekSummary({ acts, plan }) {
  const by = s => acts.filter(a => a.sport === s);
  const secs = xs => xs.reduce((t, a) => t + (a.duration_s || 0), 0);
  const tss = Math.round(acts.reduce((t, a) => t + (a.tss || 0), 0));
  const plannedTss = Math.round(plan.reduce((t, w) => t + (w.planned_tss || 0), 0));
  const plannedMin = plan.reduce((t, w) => t + (w.planned_duration_min || 0), 0);
  return (
    <div className="day week">
      <div className="stat"><span>Time</span><b>{fmtDuration(secs(acts)) || '0:00'}</b>{plannedMin > 0 && <small>of {fmtDuration(plannedMin * 60)}</small>}</div>
      <div className="stat"><span>TSS</span><b>{tss}</b>{plannedTss > 0 && <small>of {plannedTss}</small>}</div>
      {['swim', 'bike', 'run'].map(s => by(s).length > 0 && (
        <div key={s} className={`stat ${s}`}><span>{s}</span><b>{fmtDistance(s, by(s).reduce((t, a) => t + (a.distance_m || 0), 0))}</b></div>
      ))}
    </div>
  );
}

const Legend = () => (
  <div className="legend">
    <span className="c-good">On plan</span><span className="c-partial">Partly</span><span className="c-off">Way off</span>
    <span className="c-missed">Missed</span><span className="c-planned">Planned</span><span className="c-unplanned">Unplanned</span>
  </div>
);
