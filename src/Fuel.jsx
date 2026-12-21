// The Fuel tab: a nutrition plan driven by the training calendar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, q } from './db.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { MEALS, ageOn, canLose, planDay, ready, setup } from './fuel.js';
import { AVOID, DIETS, kitchen } from './food.js';
import { Level, dayPlan, fuelData, kgIn, num, saveDay, saveNutrition, toKg, wUnit } from './fuelui.jsx';
import Plan from './FuelPlan.jsx';
import LogModal from './FuelLog.jsx';
import Recipes, { Groceries, RecipeModal } from './FuelRecipes.jsx';
import Races, { Tests } from './FuelRaces.jsx';
import Progress, { Learn } from './FuelProgress.jsx';
import './fuel.css';

const TABS = { plan: ['Plan', Plan], recipes: ['Recipes', Recipes], groceries: ['Groceries', Groceries], races: ['Races', Races], tests: ['Tests', Tests], progress: ['Progress', Progress], learn: ['Learn', Learn], setup: ['Setup', Setup] };

export default function Fuel({ me, athlete, reload }) {
  const t = D.today(), on = ready(athlete);
  const [tab, setTab] = useState(on ? 'plan' : 'setup');
  const go = k => { setTab(k); scrollTo(0, 0); };
  const [day, setDay] = useState(t);
  const [data, setData] = useState(null);
  const [own, setOwn] = useState([]); // the athlete's own recipes, meals and foods
  const [log, setLog] = useState(null); // { date, meal, view }
  const [recipe, setRecipe] = useState(null); // { r, x, date, meal }
  const [err, setErr] = useState(null);
  const from = D.addDays(D.monday(day < t ? day : t), -42), to = D.addDays(D.monday(day > t ? day : t), 13);

  const load = useCallback(async () => {
    const [d, rows] = await Promise.all([fuelData(athlete, from, to), q(db.from('recipes').select('*').eq('athlete_id', athlete.id).order('created_at'))]);
    setData(d); setOwn(rows);
  }, [athlete.id, from, to]);
  useEffect(() => { load().catch(e => setErr(e.message)); }, [load]);
  const kit = useMemo(() => kitchen(own), [own]);

  // A save changes the copy in memory at once and uploads after, so redraw straight away and only complain if the upload fails.
  const act = job => {
    const say = e => setErr(/fetch|load failed|network/i.test(e.message) ? "No connection, so that last change didn't save. Try it again in a moment." : e.message);
    const redraw = () => Promise.all([load(), reload()]).catch(say);
    setErr(null);
    job.catch(e => { say(e); redraw(); });
    return new Promise(done => setTimeout(done)).then(redraw);
  };
  const ctx = {
    me, athlete, on, n: setup(athlete), kit, data, t, day, setDay, go, act, load, setErr,
    plan: d => dayPlan(d, athlete, data),
    edit: (d, fn) => act(saveDay(athlete, d, fn)),
    tweak: patch => act(saveNutrition(athlete, patch)),
    openLog: (date, meal, view) => setLog({ date, meal, view }),
    openRecipe: (r, more) => setRecipe({ r, ...more }),
  };
  function quickLog() {
    const now = new Date(), min = now.getHours() * 60 + now.getMinutes(), { meals } = ctx.plan(day);
    ctx.openLog(day, (day === t ? meals.find(m => !m.items.length && !m.skipped && m.t >= min - 90) || meals.at(-1) : meals[0]).key);
  }
  if (!data) return err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>;
  const Page = TABS[tab][1], blocked = !on && ['plan', 'progress'].includes(tab);
  return (
    <section className="fuel">
      <div className="toolbar"><div><h1>Fuel</h1><p className="sub">{athlete.id === me.id ? 'What to eat today, from the training on your calendar' : athlete.full_name}</p></div>
        {on && <button className="btn red" onClick={quickLog}><Icon name="plus" size={16} />Log food</button>}</div>
      <div className="tabs fuel-tabs">{Object.entries(TABS).map(([k, [name]]) => <button key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>{name}</button>)}</div>
      {blocked ? <div className="empty"><p>Your plan needs your weight, height and birth year first.</p><button className="btn red" style={{ marginTop: 12 }} onClick={() => go('setup')}>Set up Fuel</button></div> : <Page key={athlete.id} ctx={ctx} />}
      {log && <LogModal ctx={ctx} date={log.date} meal={log.meal} view={log.view} onClose={() => setLog(null)} />}
      {recipe && <RecipeModal key={recipe.r.id} ctx={ctx} {...recipe} onClose={() => setRecipe(null)} />}
      {err && <Toast key={err} onDone={() => setErr(null)}>{err}</Toast>}
    </section>
  );
}

// A popover, so a failed save shows even over an open window. It goes away on its own because that window blocks taps outside it.
function Toast({ children, onDone }) {
  const ref = useRef();
  useEffect(() => { ref.current.showPopover?.(); const id = setTimeout(onDone, 9000); return () => clearTimeout(id); }, []);
  return <div ref={ref} popover="manual" className="toast" role="alert">{children}</div>;
}

// --- Setup ---
const GOALS = { performance: 'Perform and recover', maintain: 'Hold my weight', lose: 'Lose weight slowly', gain: 'Gain weight' };
const LIFE = { desk: 'Mostly sitting', light: 'Some walking', feet: 'On my feet all day', physical: 'Physical job' };
const FED = { new: 'New to eating while training', some: 'I use gels or drinks sometimes', experienced: 'I fuel every long session' };
const SHOW = { home: 'Next meal on Home', targets: 'Daily color and calories on the Calendar', logged: 'What I ate on the Calendar', workout: 'Fueling on each workout' };
const tall = cm => { const inch = Math.round((cm || 0) / 2.54); return cm ? { ft: String(Math.floor(inch / 12)), inch: String(inch % 12), cm: String(Math.round(cm)) } : { ft: '', inch: '', cm: '' }; };

const Check = ({ on, onChange, children }) => <label className="switch"><input type="checkbox" checked={on} onChange={onChange} /><span>{children}</span></label>;

function Setup({ ctx }) {
  const { athlete, n, on, t, go } = ctx, year = +t.slice(0, 4);
  const [f, setF] = useState(() => ({ ...n, sex: n.sex || '', born: n.born || '', rmr: n.rmr || '', w: n.weight_kg ? String(kgIn(n.weight_kg, n.units)) : '', gw: n.goal_weight_kg ? String(kgIn(n.goal_weight_kg, n.units)) : '', ...tall(n.height_cm) }));
  const [msg, setMsg] = useState(null);
  const set = patch => { setF({ ...f, ...patch }); setMsg(null); };
  const us = f.units === 'us', kg = s => (+s ? Math.round(toKg(+s, f.units) * 100) / 100 : null);
  const height = us ? (+f.ft * 12 + (+f.inch || 0)) * 2.54 : +f.cm;
  const row = { goal: f.goal, sex: f.sex, born: +f.born || null, height_cm: Math.round(height * 10) / 10 || null, weight_kg: kg(f.w), goal_weight_kg: kg(f.gw), rmr: +f.rmr || null, activity: f.activity, experience: f.experience,
    diet: f.diet, avoid: f.avoid, meals: f.meals, start: f.start, fasted: f.fasted, smart: f.smart, units: f.units, show: f.show };
  const okay = row.weight_kg > 30 && row.weight_kg < 250 && row.height_cm > 120 && row.height_cm < 230 && row.born > year - 100 && row.born <= year - 10;
  const units = u => { const swap = s => (+s ? String(kgIn(toKg(+s, f.units), u)) : ''); set({ units: u, w: swap(f.w), gw: swap(f.gw), ...tall(height) }); };
  const blocked = f.goal === 'lose' && okay && !canLose(row, t);
  const flip = (list, x) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x]);
  const trial = okay && ((sport, min) => planDay('2026-01-07', { ...athlete, nutrition: row }, sport ? { workouts: [{ id: 'x', date: '2026-01-07', sport, title: 'Sample', planned_duration_min: min }] } : {}));

  async function save(e) {
    e.preventDefault();
    if (!okay) return setMsg({ text: `Check your ${!(row.born > year - 100 && row.born <= year - 10) ? 'birth year' : !(row.height_cm > 120 && row.height_cm < 230) ? 'height' : 'weight'}.` });
    if (!Object.values(row.meals).some(Boolean)) return setMsg({ text: 'Keep at least one meal.' });
    await ctx.tweak(row);
    if (on) setMsg({ ok: true, text: 'Saved. Your plan is updated.' }); else go('plan');
  }
  const Pick = (k, opts) => <select value={f[k]} onChange={e => set({ [k]: e.target.value })}>{Object.entries(opts).map(([v, l]) => <option key={v} value={v}>{Array.isArray(l) ? l[0] : l}</option>)}</select>;
  const box = (label, k, more = {}) => <label>{label}<input type="number" inputMode="decimal" step="any" min="0" value={f[k]} onChange={e => set({ [k]: e.target.value })} {...more} /></label>;
  return (
    <form className="setup" onSubmit={save}>
      {!on && <div className="panel intro"><h2>Eat for the work on your calendar</h2><p>Fill this in once. The app then reads your planned and finished workouts, sets calories and macros for each day, colors every meal by carbs, and tells you what to take before, during and after each session.</p></div>}
      <div className="panel stack">
        <div className="panel-head" style={{ margin: 0 }}><h2>You</h2><div className="seg" role="group" aria-label="Units">{[['us', 'lb, ft'], ['metric', 'kg, cm']].map(([k, l]) => <button key={k} type="button" className={f.units === k ? 'on' : ''} aria-pressed={f.units === k} onClick={() => f.units !== k && units(k)}>{l}</button>)}</div></div>
        <div className="grid4">
          {box(`Weight, ${wUnit(f.units)}`, 'w', { required: true })}
          {us ? <div><span className="lbl">Height</span><div className="row gap two"><input type="number" aria-label="Feet" placeholder="ft" min="3" max="8" value={f.ft} onChange={e => set({ ft: e.target.value })} required /><input type="number" aria-label="Inches" placeholder="in" min="0" max="11" step="any" value={f.inch} onChange={e => set({ inch: e.target.value })} /></div></div> : box('Height, cm', 'cm', { required: true })}
          {box('Birth year', 'born', { required: true, placeholder: '1998' })}
          <label>Sex, for the calorie formula{Pick('sex', { '': 'Rather not say', m: 'Male', f: 'Female' })}</label>
          <label>Goal{Pick('goal', GOALS)}</label>
          {box(`Goal weight, ${wUnit(f.units)} (optional)`, 'gw')}
          <label>Your day outside training{Pick('activity', LIFE)}</label>
          {box('Tested resting calories (optional)', 'rmr', { placeholder: 'worked out for you' })}
        </div>
        {blocked && <p className="small muted">Weight loss stays off {ageOn(row, t) < 18 ? 'for athletes under 18' : 'because your weight or goal weight is low for your height'}. Your plan will hold your weight instead.</p>}
      </div>
      <div className="panel stack">
        <h2>Food</h2>
        <div className="grid2"><label>Diet{Pick('diet', DIETS)}</label><label>Eating during training{Pick('experience', FED)}</label></div>
        <div><span className="lbl">Leave out</span><div className="chips">{Object.entries(AVOID).map(([k, l]) => <button key={k} type="button" className={`chip-btn${f.avoid.includes(k) ? ' on' : ''}`} aria-pressed={f.avoid.includes(k)} onClick={() => set({ avoid: flip(f.avoid, k) })}>{l}</button>)}</div>
          <p className="small muted" style={{ marginTop: 6 }}>This hides recipes and plates that contain them. It can't promise a food is safe for an allergy, so always read the label.</p></div>
      </div>
      <div className="panel stack">
        <h2>Times</h2>
        <div className="grid3">{Object.entries(MEALS).map(([k, [name]]) => <div key={k} className="meal-time"><Check on={Boolean(f.meals[k])} onChange={() => set({ meals: { ...f.meals, [k]: f.meals[k] ? '' : { breakfast: '07:30', snack1: '10:00', lunch: '12:30', snack2: '15:30', dinner: '18:30', snack3: '20:30' }[k] } })}>{name}</Check>
          <input type="time" aria-label={`${name} time`} value={f.meals[k]} disabled={!f.meals[k]} onChange={e => e.target.value && set({ meals: { ...f.meals, [k]: e.target.value } })} /></div>)}</div>
        <div className="grid2">{[['wk', 'I usually train at, weekdays'], ['we', 'Weekends']].map(([k, l]) => <label key={k}>{l}<input type="time" value={f.start[k]} onChange={e => e.target.value && set({ start: { ...f.start, [k]: e.target.value } })} /></label>)}</div>
        <p className="small muted">Used when a workout has no start time. You can set the time of any session on the Plan tab.</p>
      </div>
      <div className="panel stack">
        <h2>How it works for you</h2>
        <Check on={f.smart} onChange={() => set({ smart: !f.smart })}><b>Smart adjustments.</b> When I log or skip a meal, move the difference to the meals I have left.</Check>
        <Check on={f.fasted} onChange={() => set({ fasted: !f.fasted })}><b>Short sessions on empty are fine.</b> Turn off to get a small snack before every early session.</Check>
        <span className="lbl" style={{ margin: '4px 0 -4px' }}>Show on the rest of the app</span>
        {Object.entries(SHOW).map(([k, l]) => <Check key={k} on={f.show[k]} onChange={() => set({ show: { ...f.show, [k]: !f.show[k] } })}>{l}</Check>)}
        <p className="small muted">FTP, run threshold pace and swim pace come from Settings and make the training calories more accurate. {athlete.ftp || athlete.run_threshold_pace ? '' : 'None are saved yet.'}</p>
      </div>
      {trial && <div className="panel"><h2>What this gives you</h2><div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Day</th><th>Carb level</th><th>Calories</th><th>Carbs</th><th>Protein</th><th>Fat</th></tr></thead>
        <tbody>{[['Rest day', trial()], ['1 hour easy run', trial('run', 60)], ['3 hour ride', trial('bike', 180)]].map(([name, p]) => <tr key={name}><td><b>{name}</b></td><td><Level level={p.level} /></td><td>{num(p.total.k)}</td><td>{num(p.total.c)} g</td><td>{num(p.total.p)} g</td><td>{num(p.total.f)} g</td></tr>)}</tbody></table></div></div>}
      <div className="row gap"><button className="btn red">{on ? 'Save' : 'Build my plan'}</button>{msg && <span className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</span>}</div>
      <p className="small muted">This saves with the rest of your data in the open online database, so anyone with the address could read it.</p>
    </form>
  );
}
