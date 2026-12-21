import { useEffect, useState, useCallback } from 'react';
import { ACTIVITY_COLS, db, q } from './db.js';
import { fmtDuration, fmtDistance } from './metrics.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import WorkoutModal from './WorkoutModal.jsx';
import ActivityModal from './ActivityModal.jsx';
import { AddMenu, PlannedChip, ActivityChip, fitnessByDay } from './Calendar.jsx';
import { NextMeal } from './fuelui.jsx';
import { Failed, Loading } from './ui.jsx';

const DAYS = 7; // today plus the next six days

// Start page like TrainingPeaks' Home: what's on today and tomorrow, the week ahead, and fitness at a glance.
export default function Home({ me, athlete, goTo }) {
  const t = D.today();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(null);
  const [err, setErr] = useState(null);
  const from = D.addDays(t, -120), to = D.addDays(t, DAYS - 1);

  const load = useCallback(async () => {
    setErr(null);
    const [workouts, activities] = await Promise.all([
      q(db.from('workouts').select('*').eq('athlete_id', athlete.id).gte('date', D.monday(t)).lte('date', to)),
      q(db.from('activities').select(ACTIVITY_COLS).eq('athlete_id', athlete.id).gte('date', from).lte('date', to)),
    ]);
    setData({ workouts, activities, fit: fitnessByDay([], activities, workouts, from, to) });
  }, [athlete.id, t, from, to]);
  const reload = () => load().catch(e => setErr(e.message));
  useEffect(() => { reload(); }, [load]);

  if (err) return <Failed retry={reload}>{err}</Failed>;
  if (!data) return <Loading />;
  const { workouts, activities, fit } = data;
  const linked = new Set(workouts.map(w => w.activity_id).filter(Boolean));
  const actById = Object.fromEntries(activities.map(a => [a.id, a]));
  const now = fit[t], weekAgo = fit[D.addDays(t, -7)];
  const wk = D.monday(t);
  const thisWeek = activities.filter(a => a.date >= wk && a.date <= t);
  const planWeek = workouts.filter(w => w.date >= wk && w.date <= D.addDays(wk, 6));
  const sum = (xs, f) => xs.reduce((s, x) => s + (f(x) || 0), 0);
  const recent = activities.filter(a => a.date <= t).sort((a, b) => (b.date > a.date ? 1 : -1)).slice(0, 6);

  const dayCard = (day, big) => {
    const plans = workouts.filter(w => w.date === day);
    const extras = activities.filter(a => a.date === day && !linked.has(a.id));
    return (
      <div key={day} className={`home-day${big ? ' big' : ''}`}>
        <div className="home-day-head">
          <h2>{day === t ? 'Today' : day === D.addDays(t, 1) ? 'Tomorrow' : D.label(day, { weekday: 'long' })}
            <span className="muted"> {D.label(day, { month: 'short', day: 'numeric' })}</span></h2>
          <button className="icon-btn" aria-label={`Add to ${D.label(day)}`} title="Add a workout" onClick={() => setAdding(day)}><Icon name="plus" /></button>
        </div>
        <div className="home-chips">
          {plans.map(w => <PlannedChip key={w.id} w={w} act={actById[w.activity_id]} today={t} onClick={() => setOpen({ kind: 'workout', item: w })} />)}
          {extras.map(a => <ActivityChip key={a.id} a={a} onClick={() => setOpen({ kind: 'activity', item: a })} />)}
          {big && !plans.length && !extras.length && <button className="pill add" onClick={() => setAdding(day)}><Icon name="plus" size={16} />Add a workout</button>}
          {!big && !plans.length && !extras.length && <span className="small faint">Rest or nothing planned</span>}
        </div>
      </div>
    );
  };

  return (
    <section className="home">
      <div className="home-main">
        {dayCard(t, true)}
        {dayCard(D.addDays(t, 1), true)}
        <div className="panel">
          <div className="panel-head"><h2>Coming up</h2><button className="link" onClick={() => goTo('calendar')}>Open calendar</button></div>
          {Array.from({ length: DAYS - 2 }, (_, i) => dayCard(D.addDays(t, i + 2)))}
        </div>
      </div>

      <div className="home-side">
        <div className="panel">
          <div className="panel-head"><h2>Performance</h2><button className="link" onClick={() => goTo('dashboard')}>Dashboard</button></div>
          <div className="metric-tiles">
            {[['ctl', 'Fitness', 'CTL'], ['atl', 'Fatigue', 'ATL'], ['tsb', 'Form', 'TSB']].map(([k, name, abbr]) => {
              const d = now && weekAgo ? Math.round(now[k] - weekAgo[k]) : 0;
              return (
                <div key={k} className={`tile ${k}`}>
                  <span>{name}</span><b>{now ? Math.round(now[k]) : 0}</b>
                  <small title={abbr}>{d > 0 ? `+${d}` : d} this week</small>
                </div>
              );
            })}
          </div>
        </div>

        <NextMeal athlete={athlete} goTo={goTo} stamp={data} />

        <div className="panel">
          <div className="panel-head"><h2>This week</h2><span className="small muted">since {D.label(wk, { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
          <div className="week-totals">
            <div><span>Time</span><b>{fmtDuration(sum(thisWeek, a => a.duration_s)) || '0:00'}</b><small>of {fmtDuration(sum(planWeek, w => w.planned_duration_min * 60)) || '0:00'} planned</small></div>
            <div><span>TSS</span><b>{Math.round(sum(thisWeek, a => a.tss))}</b><small>of {Math.round(sum(planWeek, w => +w.planned_tss))} planned</small></div>
            <div><span>Workouts</span><b>{planWeek.filter(w => w.activity_id).length} / {planWeek.length}</b><small>done</small></div>
          </div>
          {['swim', 'bike', 'run', 'strength'].map(s => {
            const xs = thisWeek.filter(a => a.sport === s);
            return xs.length > 0 && (
              <div key={s} className={`wk-row sport ${s}`}><span><Icon name={s} size={15} /> {s[0].toUpperCase() + s.slice(1)}</span>
                <b>{s === 'strength' ? `${xs.length}x` : fmtDistance(s, sum(xs, a => a.distance_m))} · {fmtDuration(sum(xs, a => a.duration_s))}</b></div>
            );
          })}
        </div>

        <div className="panel">
          <div className="panel-head"><h2>Recent activities</h2></div>
          {recent.length ? recent.map(a => (
            <button key={a.id} className={`recent ${a.sport}`} onClick={() => setOpen({ kind: 'activity', item: a })}>
              <Icon name={a.sport} size={18} />
              <span className="grow"><b>{a.title}</b><small>{D.label(a.date)}</small></span>
              <span className="num">{fmtDuration(a.duration_s)}{a.tss != null && <small>{Math.round(a.tss)} TSS</small>}</span>
            </button>
          )) : <p className="small muted">Upload a watch file from the calendar to see it here.</p>}
        </div>
      </div>

      {adding && <AddMenu date={adding} onClose={() => setAdding(null)}
        onPick={s => { setAdding(null); setOpen({ kind: 'workout', item: { athlete_id: athlete.id, date: adding, sport: s, steps: [], exercises: [] } }); }} />}
      {open?.kind === 'workout' && <WorkoutModal me={me} athlete={athlete} workout={open.item} fit={fit[open.item.date]}
        onClose={() => setOpen(null)} onSaved={reload} onOpenActivity={a => setOpen({ kind: 'activity', item: a })} />}
      {open?.kind === 'activity' && <ActivityModal me={me} athlete={athlete} activityId={open.item.id}
        onClose={() => setOpen(null)} onSaved={reload} />}
    </section>
  );
}
