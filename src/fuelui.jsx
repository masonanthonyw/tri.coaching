// Fuel pieces shared by the Fuel tab, Home, the calendar and the workout screen.
// The food and recipe lists stay out of here so the rest of the app doesn't have to load them.
import { useEffect, useState } from 'react';
import { ACTIVITY_COLS, db, q } from './db.js';
import * as D from './dates.js';
import { LEVEL, clamp, clock, fuelFor, planDay, ready, sessionsOn, setup } from './fuel.js';

// --- Units ---
const LB = 2.20462, OZ = 29.57;
export const toKg = (x, units) => (units === 'us' ? x / LB : +x);
export const kgIn = (kg, units) => Math.round((units === 'us' ? kg * LB : kg) * 10) / 10;
export const wUnit = units => (units === 'us' ? 'lb' : 'kg');
export const fluid = (ml, units) => (units === 'us' ? `${Math.round(ml / OZ)} oz` : `${Math.round(ml)} ml`);
export const fluidSpan = ([lo, hi], units) => (lo ? `${fluid(lo, units).split(' ')[0]} to ${fluid(hi, units)}` : `up to ${fluid(hi, units)}`);
export const mins = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const num = x => Math.round(x).toLocaleString();

// --- Data ---
// Everything the daily plan needs. Races and tests are read whole, and workouts run a few days past the end for "tomorrow" and carb loads.
export async function fuelData(athlete, from, to) {
  const get = (table, lo, hi, cols = '*') => {
    let x = db.from(table).select(cols).eq('athlete_id', athlete.id);
    if (lo) x = x.gte('date', lo).lte('date', hi);
    return q(x);
  };
  const far = D.addDays(to, 3);
  const [workouts, activities, races, tests, days] = await Promise.all([get('workouts', from, far), get('activities', from, far, ACTIVITY_COLS), get('races'), get('fuel_tests'), get('fuel_days', from, to)]);
  return { workouts, activities, races, tests, days: Object.fromEntries(days.map(d => [d.date, d])) };
}
export const dayPlan = (date, athlete, data) => planDay(date, athlete, { ...data, log: data.days[date] });

// Change one day's food log: fn takes the saved row and returns the new one, and runs again on fresh data if another device saved first.
export async function saveDay(athlete, date, fn) {
  const run = async () => {
    const [row] = await q(db.from('fuel_days').select('*').eq('athlete_id', athlete.id).eq('date', date));
    const next = fn({ items: [], skipped: [], ...row });
    await q(row ? db.from('fuel_days').update(next).eq('id', row.id) : db.from('fuel_days').insert({ ...next, athlete_id: athlete.id, date }));
  };
  try { await run(); } catch (e) { if (!/another device/.test(e.message)) throw e; await run(); }
}

// Change nutrition settings, starting from what is saved now so two quick taps don't undo each other.
export async function saveNutrition(athlete, patch) {
  const [p] = await q(db.from('profiles').select('*').eq('id', athlete.id));
  await q(db.from('profiles').update({ nutrition: { ...p.nutrition, ...patch } }).eq('id', athlete.id));
}

// --- Bits ---
export const Level = ({ level, children }) => <span className={`lvl l${level}`}><i />{children || `${LEVEL[level]} carb`}</span>;

export function Meter({ name, eaten, goal, unit = ' g' }) {
  const left = Math.round(goal - eaten);
  return (
    <div className="meter">
      <span>{name}</span>
      <b>{num(eaten)}<small> / {num(goal)}{unit}</small></b>
      <div className="bar" role="img" aria-label={`${name}: ${num(eaten)} of ${num(goal)}${unit}`}><i style={{ width: `${goal ? clamp((eaten / goal) * 100, 0, 100) : 0}%` }} /></div>
      <small>{left >= 0 ? `${num(left)}${unit} left` : `${num(-left)}${unit} over`}</small>
    </div>
  );
}

// What to take before, during and after one session.
export function SessionFuel({ s, units }) {
  const { before, during, after } = s.fuel;
  return (
    <div className="sfuel">
      <div><span>Before</span>
        {before.level ? <><b>At least {before.carbs} g carbs</b><Level level={before.level} /></> : <><b>Nothing needed</b><small>A few bites if you wake up hungry</small></>}
      </div>
      <div><span>During</span>
        <b>{during.high ? `${during.low === during.high ? '' : `${during.low} to `}${during.high} g carbs an hour` : 'Water is enough'}</b>
        {during.high > 0 && <small>About {during.total} g in all</small>}
        <small>{fluidSpan(during.fluid, units)} an hour{during.tested ? ', from your sweat test' : ''}</small>
        {during.sodium && <small>{during.sodium[0]} to {during.sodium[1]} mg sodium an hour</small>}
      </div>
      <div><span>After</span>
        <b>{after.protein} g protein{after.carbs ? `, ${after.carbs} g carbs` : ''}</b><Level level={after.level} />
      </div>
    </div>
  );
}

// The workout screen's fueling panel, worked out from the plan as it is being edited.
export function WorkoutFuel({ athlete, workout, activity }) {
  const n = setup(athlete), on = ready(athlete) && n.show.workout;
  const [tests, setTests] = useState([]);
  useEffect(() => { if (on) q(db.from('fuel_tests').select('*').eq('athlete_id', athlete.id)).then(setTests).catch(() => {}); }, [athlete.id, on]);
  if (!on) return null;
  const w = { ...workout, id: 'edit', activity_id: activity?.id };
  const [s] = sessionsOn(w.date, { workouts: [w], activities: activity ? [{ ...activity, date: w.date }] : [] }, athlete);
  if (!s) return null;
  return <div><span className="lbl">Fueling</span><SessionFuel s={{ ...s, fuel: fuelFor(s, athlete, tests) }} units={n.units} /></div>;
}

// Home's card: the next thing to eat today. stamp changes when Home reloads.
export function NextMeal({ athlete, goTo, stamp }) {
  const [days, setDays] = useState(null); // today and tomorrow
  const t = D.today(), on = ready(athlete) && setup(athlete).show.home;
  useEffect(() => {
    const two = [t, D.addDays(t, 1)];
    if (on) fuelData(athlete, ...two).then(d => setDays(two.map(x => dayPlan(x, athlete, d)))).catch(() => {});
  }, [athlete, t, on, stamp]);
  if (!on || !days) return null;
  const [p, tomorrow] = days, d = new Date(), now = d.getHours() * 60 + d.getMinutes();
  const today = p.meals.find(m => !m.items.length && !m.skipped && m.t >= now - 60), next = today || tomorrow.meals[0];
  return (
    <div className="panel">
      <div className="panel-head"><h2>Fuel today</h2><button className="link" onClick={() => goTo('fuel')}>Open plan</button></div>
      <Level level={p.level}>{p.title}</Level>
      {next && <p className="next-meal"><b>{next.name}</b> {!today && 'tomorrow '}at {clock(next.t)}: {next.c} g carbs, {next.p} g protein, {next.f} g fat</p>}
      <Meter name="Calories" eaten={p.eaten[0]} goal={p.total.k} unit=" kcal" />
    </div>
  );
}

// Daily carb color and calories for the calendar's day headers. Empty until Fuel is set up.
export function useFuelDays(athlete, view) {
  const [map, setMap] = useState({});
  const { show } = setup(athlete), on = ready(athlete) && (show.targets || show.logged);
  useEffect(() => {
    if (!on || !view) { setMap({}); return; }
    let live = true;
    const end = D.addDays(view.from, view.weeks * 7 - 1);
    fuelData(athlete, view.from, end).then(data => {
      if (!live) return;
      const out = {};
      for (let d = view.from; d <= end; d = D.addDays(d, 1)) {
        const p = dayPlan(d, athlete, data);
        out[d] = { level: p.level, title: p.title, race: p.race?.name, goal: show.targets && p.total.k, ate: show.logged && p.eaten[0] };
      }
      setMap(out);
    }).catch(() => {});
    return () => { live = false; };
  }, [athlete, view, on]);
  return map;
}
export function FuelTag({ d }) {
  if (!d) return null;
  const text = [d.goal && `target ${num(d.goal)} kcal`, d.ate > 0 && `ate ${num(d.ate)}`].filter(Boolean);
  return <>
    <span className={`day-fuel l${d.level}`} title={[d.title, ...text].join(', ')}><i /><span className="sr">{[d.title, ...text].join(', ')}</span>
      <span aria-hidden="true">{d.ate > 0 && <span className="ate-n">{num(d.ate)}{d.goal ? ' / ' : ''}</span>}{d.goal ? num(d.goal) : ''}{(d.goal || d.ate > 0) && <span className="ate-n"> kcal</span>}</span></span>
    {d.race && <span className="race-tag">{d.race}</span>}
  </>;
}
