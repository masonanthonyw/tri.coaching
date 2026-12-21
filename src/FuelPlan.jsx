import { useState } from 'react';
import { db, q } from './db.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { LEVEL, clock, countdown, fuelIdeas, hhmm, hm, round } from './fuel.js';
import { logPlain, matchRecipes, nice, produce, rowText } from './food.js';
import { Level, Meter, SessionFuel, fluid, fluidSpan, kgIn, mins, num, toKg, wUnit } from './fuelui.jsx';
import WorkoutModal from './WorkoutModal.jsx';
import ActivityModal from './ActivityModal.jsx';

const macroLine = (c, p, f, k) => `${num(c)} g carbs · ${num(p)} g protein · ${num(f)} g fat · ${num(k)} kcal`;
const daysTo = (a, b) => Math.round((D.parse(b) - D.parse(a)) / 864e5);
const inDays = d => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);

// One plain sentence on why the day looks the way it does.
function why(p) {
  const on = p.sessions.filter(s => !s.skipped), work = num(p.energy.work);
  const paused = p.n.goal === 'lose' && p.goal !== 'lose' ? ' Your calorie cut is paused for the race.' : '';
  if (p.race) return `${p.race.name} starts at ${clock(hm(p.race.start || '07:00'))}. Stick to food you have practiced with.`;
  if (p.load) return `${p.load.name} is ${inDays(daysTo(p.date, p.load.date))}. High carb, low fat and low fiber today, so you start with full tanks.${paused}`;
  if (p.energy.work < 50) return `No training to fuel, so carbs come down and protein stays up for repair.${paused}`;
  const names = on.map(s => `${s.title} (${mins(s.seconds)})`).join(' and ');
  return `${names} ${on.length > 1 ? 'burn' : 'burns'} about ${work} kcal. ${['', 'It is light work, so carbs stay low.', 'Carbs go up around it.', 'Carbs go up all day, most of all around training.'][p.level]}${paused}`;
}

export default function Plan({ ctx }) {
  const { me, athlete, day, setDay, t } = ctx;
  const [show, setShow] = useState('all');
  const [full, setFull] = useState(true);
  const [open, setOpen] = useState(null); // workout or activity being viewed
  const p = ctx.plan(day), wk = D.monday(day);
  const week = Array.from({ length: 7 }, (_, i) => ctx.plan(D.addDays(wk, i)));
  const rows = [
    ...(show === 'training' ? [] : p.meals.map(m => ({ key: m.key, t: m.t, meal: m }))),
    ...(show === 'meals' ? [] : p.sessions.map(s => ({ key: s.key, t: s.start, s }))),
  ].sort((a, b) => a.t - b.t);
  const ideas = {}; // a recipe for each open meal, never the same one twice in a day
  if (full) for (const m of p.meals) if (!m.items.length && !m.skipped && m.k > 0) {
    const pick = matchRecipes(m, ctx.n, ctx.kit, p, day, 8).find(x => !Object.values(ideas).some(y => y.r === x.r));
    if (pick) ideas[m.key] = pick;
  }
  const main = [...p.sessions].sort((a, b) => (b.fuel?.during.total || 0) - (a.fuel?.during.total || 0))[0]?.key; // where in-session food is listed

  return (
    <>
      <div className="wk-strip">
        <button className="icon-btn" aria-label="Previous week" onClick={() => setDay(D.addDays(day, -7))}><Icon name="left" /></button>
        <div className="wk-days">
          {week.map(w => (
            <button key={w.date} className={`wk-day${w.date === day ? ' on' : ''}${w.date === t ? ' today' : ''}`} aria-pressed={w.date === day} onClick={() => setDay(w.date)}>
              <small>{w.date === t ? 'Today' : D.label(w.date, { weekday: 'short' })}</small><b>{+w.date.slice(8)}</b>
              <Level level={w.level}>{w.race ? 'Race' : w.load ? 'Load' : LEVEL[w.level]}</Level>
              <span className="wk-sports">{w.sessions.map(s => <span key={s.key} className={s.sport}><Icon name={s.race ? 'flag' : s.sport} size={15} /></span>)}</span>
            </button>
          ))}
        </div>
        <button className="icon-btn" aria-label="Next week" onClick={() => setDay(D.addDays(day, 7))}><Icon name="right" /></button>
      </div>

      {!week.some(w => w.sessions.length) && <p className="notice">Nothing is on your calendar this week, so every day is planned as rest. Add workouts and this plan changes with them. <a href="#calendar">Open the Calendar</a></p>}

      <div className="fuel-grid">
        <div className="stack">
          <div className="fuel-day">
            <div className="row gap between">
              <div className="row gap"><h2>{D.label(day, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><Level level={p.level}>{p.title}</Level></div>
              {day !== t && <button className="pill" onClick={() => setDay(t)}>Today</button>}
            </div>
            <p className="muted">{why(p)}</p>
          </div>
          <div className="meters">
            <Meter name="Calories" eaten={p.eaten[0]} goal={p.total.k} unit="" />
            <Meter name="Carbs" eaten={p.eaten[3]} goal={p.total.c} />
            <Meter name="Protein" eaten={p.eaten[1]} goal={p.total.p} />
            <Meter name="Fat" eaten={p.eaten[2]} goal={p.total.f} />
          </div>
          <div className="row between gap">
            <div className="seg" role="group" aria-label="Show">
              {[['all', 'Meals and training'], ['meals', 'Meals'], ['training', 'Training']].map(([k, l]) => <button key={k} className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
            </div>
            <button className="btn sm ghost" onClick={() => setFull(!full)}>{full ? 'Collapse' : 'Expand'}</button>
          </div>
          <ul className="timeline">
            {rows.map(r => (
              <li key={r.key}>
                <span className="tl-time">{!r.meal?.extra && clock(r.t)}</span>
                {r.meal ? <Meal ctx={ctx} p={p} m={r.meal} full={full} idea={ideas[r.key]} />
                  : r.s.race ? <RaceCard ctx={ctx} p={p} full={full} />
                    : <Session ctx={ctx} p={p} s={r.s} full={full} took={r.s.key === main} onOpen={() => setOpen(r.s)} />}
              </li>
            ))}
          </ul>
          {!rows.length && <p className="empty">No training on this day. Add a workout on the Calendar and it shows up here with its fueling.</p>}
        </div>
        <Side ctx={ctx} p={p} />
      </div>

      {open?.workout && <WorkoutModal me={me} athlete={athlete} workout={open.workout} onClose={() => setOpen(null)} onSaved={ctx.load} onOpenActivity={a => setOpen({ activity: a })} />}
      {open && !open.workout && <ActivityModal me={me} athlete={athlete} activityId={open.activity.id} onClose={() => setOpen(null)} onSaved={ctx.load} />}
    </>
  );
}

const toggle = (key, on) => r => ({ ...r, skipped: on ? [...r.skipped, key] : r.skipped.filter(k => k !== key) });

function Meal({ ctx, p, m, full, idea }) {
  const { n, edit } = ctx, logged = m.items.length > 0;
  return (
    <div className={`tl-card${m.skipped ? ' off' : ''}`}>
      <div className="row gap">
        <h3>{m.name}</h3>{!m.extra && <Level level={m.level} />}
        {logged && <span className="tick"><Icon name="check" size={14} />Logged</span>}
      </div>
      {!m.extra && <p className={`mac${logged ? ' muted' : ''}`}>{logged && 'Target: '}{macroLine(m.c, m.p, m.f, m.k)}</p>}
      {m.moved && full && !m.skipped && <p className="small muted">Changed from {m.plan.c} g carbs and {m.plan.p} g protein to fit what you logged.</p>}
      {logged && <>
        <p className="mac">Ate: {macroLine(m.eaten[3], m.eaten[1], m.eaten[2], m.eaten[0])}</p>
        {full && <ul className="ate">{m.items.map((x, i) => <li key={i}>{rowText(x)}</li>)}</ul>}
      </>}
      {full && m.note && !logged && !m.skipped && <p className="small muted">{m.note}</p>}
      {idea && <p className="small">Idea: <button className="link" onClick={() => ctx.openRecipe(idea.r, { x: idea.x, date: p.date, meal: m.key })}>{idea.r.t}</button>{idea.x !== 1 && `, ${nice(idea.x)} serving${idea.x > 1 ? 's' : ''}`}</p>}
      {m.skipped ? <p className="small muted">Skipped.{n.smart && ' Its food moved to the meals you have left.'} <button className="link" onClick={() => edit(p.date, toggle(m.key))}>Undo</button></p>
        : (full || !logged) && <div className="row gap">
          <button className="btn sm ink" onClick={() => ctx.openLog(p.date, m.key)}>{logged ? 'Edit' : 'Log food'}</button>
          {!m.extra && <button className="btn sm" onClick={() => ctx.openLog(p.date, m.key, 'ideas')}>What to eat</button>}
          {!logged && <>
            <button className="btn sm ghost" onClick={() => edit(p.date, r => ({ ...r, items: [...r.items, logPlain('plan', 'Ate as planned', m.key, [m.k, m.p, m.f, m.c, 0, 0])] }))}>Ate as planned</button>
            <button className="btn sm ghost" onClick={() => edit(p.date, toggle(m.key, true))}>Skip</button>
          </>}
        </div>}
    </div>
  );
}

function Session({ ctx, p, s, full, took, onOpen }) {
  const { n, edit, act } = ctx, d = s.fuel.during;
  const ate = took ? p.items.filter(x => x.m === 'during') : [];
  const move = v => v && act(q(db.from('workouts').update({ planned_start: v }).eq('id', s.workout.id)));
  return (
    <div className={`tl-card train ${s.sport}${s.skipped ? ' off' : ''}`}>
      <div className="row gap">
        <Icon name={s.sport} size={20} /><h3><button className="plain" onClick={onOpen}>{s.title}</button></h3>
        <span className="muted">{mins(s.seconds)}{s.guess && ' (no time planned, so this is a guess)'} · {num(round(s.kcal, 10))} kcal</span>
        {s.done && <span className="tick"><Icon name="check" size={14} />Done</span>}
        <span className="grow" />
        {s.workout && !s.done && !s.skipped && <label className="start">Start <input type="time" key={s.start} defaultValue={hhmm(s.start)} onBlur={e => e.target.value !== hhmm(s.start) && move(e.target.value)} /></label>}
      </div>
      {s.skipped ? <p className="small muted">Marked as not done, so today's food came down. <button className="link" onClick={() => edit(p.date, toggle(s.key))}>Undo</button></p>
        : full && <>
          <SessionFuel s={s} units={n.units} />
          {ate.length > 0 && <p className="small"><b>Took in {Math.round(p.eatenDuring[3])} g carbs:</b> {ate.map(rowText).join(', ')}</p>}
          <div className="row gap">
            {d.high > 0 && <button className="btn sm" onClick={() => ctx.openLog(p.date, 'during')}>Log what you took</button>}
            {!s.done && <button className="btn sm ghost" onClick={() => edit(p.date, toggle(s.key, true))}>Not doing it</button>}
          </div>
          {d.high > 0 && <details className="more"><summary>Ways to hit {d.low === d.high ? d.high : `${d.low} to ${d.high}`} g an hour</summary>
            <ul>{fuelIdeas(d.low, d.high, s.sport).map(x => <li key={x}>{x}</li>)}</ul></details>}
        </>}
    </div>
  );
}

const LEG = { swim: 'Swim', bike: 'Bike', run: 'Run' };
function RaceCard({ ctx, p, full }) {
  const rp = p.racePlan;
  return (
    <div className="tl-card train race">
      <div className="row gap"><Icon name="flag" size={20} /><h3>{p.race.name}</h3><span className="muted">about {mins(rp.seconds)} · {rp.carbs} g carbs on course</span></div>
      {full && <table className="legs"><tbody>{rp.during.map(d => (
        <tr key={d.sport}><th>{LEG[d.sport]}</th><td>{clock(d.start)}</td><td>{d.high ? `${d.low} to ${d.high} g carbs an hour` : 'Nothing to take'}</td><td>{d.fluid ? `${fluidSpan(d.fluid, ctx.n.units)} an hour` : ''}</td></tr>
      ))}</tbody></table>}
      <div className="row gap"><button className="btn sm ink" onClick={() => ctx.openLog(p.date, 'during')}>Log what you took</button><button className="btn sm" onClick={() => ctx.go('races')}>Open race plan</button></div>
    </div>
  );
}

const CHECKS = [['energy', 'Energy', 'flat', 'great'], ['hunger', 'Hunger', 'low', 'high'], ['soreness', 'Soreness', 'none', 'a lot'], ['gut', 'Stomach', 'upset', 'settled']];

function Side({ ctx, p }) {
  const { n, kit, data, t, edit } = ctx, u = n.units, log = data.days[p.date] || {}, e = p.energy;
  const sips = u === 'us' ? [8, 16, 24].map(x => [`+${x} oz`, x * 29.57]) : [250, 500, 750].map(x => [`+${x} ml`, x]);
  const set = patch => edit(p.date, r => ({ ...r, ...patch }));
  const check = (k, v) => edit(p.date, r => ({ ...r, checkin: { ...r.checkin, [k]: v } }));
  const race = data.races.filter(r => r.date >= t).sort((a, b) => (a.date > b.date ? 1 : -1))[0];
  const todo = race && countdown(race).find(x => x.date >= t && !race.done?.includes(x.id));
  const latest = Object.values(data.days).filter(d => d.weight_kg).sort((a, b) => (a.date > b.date ? 1 : -1)).at(-1);

  async function weigh(ev) {
    ev.preventDefault();
    const kg = toKg(+new FormData(ev.target).get('w'), u);
    if (!(kg > 25 && kg < 300)) return;
    await edit(p.date, r => ({ ...r, weight_kg: Math.round(kg * 100) / 100 }));
    if (!latest || p.date >= latest.date) ctx.tweak({ weight_kg: Math.round(kg * 100) / 100 }); // the newest weigh-in drives the plan
  }
  return (
    <div className="stack">
      {race && (
        <div className="panel">
          <div className="panel-head"><h2>Next race</h2><button className="link" onClick={() => ctx.go('races')}>Race plan</button></div>
          <p><b>{race.name}</b> {inDays(daysTo(t, race.date))}</p>
          {todo && <p className="small muted">Next: {todo.title}, {D.label(todo.date, { month: 'short', day: 'numeric' })}</p>}
        </div>
      )}
      <div className="panel">
        <div className="panel-head"><h2>Water</h2><span className="small muted">{fluid(log.water_ml || 0, u)} of {fluid(p.fluid_ml, u)}</span></div>
        <div className="bar" role="img" aria-label={`${fluid(log.water_ml || 0, u)} of ${fluid(p.fluid_ml, u)}`}><i style={{ width: `${Math.min(100, ((log.water_ml || 0) / p.fluid_ml) * 100)}%` }} /></div>
        <div className="row gap" style={{ marginTop: 10 }}>
          {sips.map(([l, ml]) => <button key={l} className="btn sm" onClick={() => edit(p.date, r => ({ ...r, water_ml: Math.round((r.water_ml || 0) + ml) }))}>{l}</button>)}
          {log.water_ml > 0 && <button className="btn sm ghost" onClick={() => set({ water_ml: 0 })}>Reset</button>}
        </div>
      </div>
      <div className="panel">
        <div className="panel-head"><h2>Fiber and produce</h2></div>
        <div className="wk-row"><span>Fiber</span><b>{Math.round(p.eaten[4])} <small>/ {p.fiber} g{p.load || p.race ? ' at most' : ''}</small></b></div>
        <div className="wk-row"><span>Fruit and vegetables</span><b>{nice(produce(p.items, kit)) || 0} <small>/ {p.load || p.race ? 2 : 6} servings</small></b></div>
      </div>
      <div className="panel">
        <div className="panel-head"><h2>How do you feel?</h2></div>
        <div className="checks">
          <label className="row between">Sleep, hours<input type="number" min="0" max="16" step="0.5" key={`${p.date}${log.checkin?.sleep}`} defaultValue={log.checkin?.sleep ?? ''} onBlur={ev => +ev.target.value !== (log.checkin?.sleep || 0) && check('sleep', +ev.target.value)} /></label>
          {CHECKS.map(([k, name, lo, hi]) => (
            <div key={k} className="row between" role="group" aria-label={`${name}, 1 ${lo} to 5 ${hi}`}>
              <span>{name} <small className="faint">{lo} to {hi}</small></span>
              <div className="seg">{[1, 2, 3, 4, 5].map(v => <button key={v} className={log.checkin?.[k] === v ? 'on' : ''} aria-pressed={log.checkin?.[k] === v} onClick={() => check(k, v)}>{v}</button>)}</div>
            </div>
          ))}
        </div>
      </div>
      <form className="panel" onSubmit={weigh}>
        <div className="panel-head"><h2>Weight</h2>{latest && <span className="small muted">Last: {kgIn(latest.weight_kg, u)} {wUnit(u)}, {D.label(latest.date, { month: 'short', day: 'numeric' })}</span>}</div>
        <div className="row gap"><input name="w" type="number" step="0.1" aria-label={`Weight in ${wUnit(u)}`} key={`${p.date}${log.weight_kg}`} defaultValue={log.weight_kg ? kgIn(log.weight_kg, u) : ''} placeholder={wUnit(u)} style={{ width: 110 }} required /><button className="btn sm">Save</button></div>
      </form>
      <div className="panel">
        <div className="panel-head"><h2>Where the calories come from</h2></div>
        <div className="wk-row"><span>Body at rest</span><b>{num(e.rest)}</b></div>
        <div className="wk-row"><span>Daily life</span><b>{num(e.life)}</b></div>
        <div className="wk-row"><span>Training</span><b>{num(e.work)}</b></div>
        {Math.abs(e.goal) >= 50 && <div className="wk-row"><span>{p.load ? 'Carb load' : p.race ? 'Not eaten back on race day' : { lose: 'Weight loss', gain: 'Weight gain' }[p.goal] || (e.goal < 0 ? 'Rest day trim' : 'Safe minimum and extra carbs')}</span><b>{e.goal > 0 ? '+' : ''}{num(e.goal)}</b></div>}
        <div className="wk-row"><span><b>Target</b></span><b>{num(p.total.k)} kcal</b></div>
      </div>
    </div>
  );
}
