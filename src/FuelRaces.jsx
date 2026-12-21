import { useState } from 'react';
import { db, q } from './db.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { Modal, ask } from './ui.jsx';
import { ClockInput } from './fields.jsx';
import { fmtDuration } from './metrics.js';
import { RACES, UNTESTED, carbResult, clock, countdown, isLong, raceLegs, raceSeconds, racePlan, round, sweatRate, sweatResult, tested } from './fuel.js';
import { fluid, fluidSpan, kgIn, mins, num, toKg, wUnit } from './fuelui.jsx';

const LEG = { swim: 'Swim', bike: 'Bike', run: 'Run' };
const daysTo = (a, b) => Math.round((D.parse(b) - D.parse(a)) / 864e5);
const away = d => (d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d < 0 ? `${-d} days ago` : d < 21 ? `${d} days to go` : `${Math.round(d / 7)} weeks to go`);

// --- Races ---
export default function Races({ ctx }) {
  const { data, t } = ctx, [pick, setPick] = useState(null), [edit, setEdit] = useState(null);
  const races = [...data.races].sort((a, b) => (a.date > b.date ? 1 : -1)), next = races.filter(r => r.date >= t), past = races.filter(r => r.date < t).reverse();
  const shown = races.find(r => r.id === pick) || next[0] || past[0];
  const item = r => (
    <button key={r.id} className={`race-item${r === shown ? ' on' : ''}`} aria-pressed={r === shown} onClick={() => setPick(r.id)}>
      <b>{r.name}</b><small>{RACES[r.type]?.[0]} · {D.label(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</small><span>{away(daysTo(t, r.date))}</span></button>);
  return (
    <>
      <div className="race-grid">
        <div className="stack">
          <button className="btn red" onClick={() => setEdit({})}><Icon name="plus" size={16} />Add a race</button>
          {next.length > 0 && <div className="panel tight"><h3 className="menu-h">Upcoming</h3>{next.map(item)}</div>}
          {past.length > 0 && <div className="panel tight"><h3 className="menu-h">Past</h3>{past.map(item)}</div>}
        </div>
        {shown ? <Race key={shown.id} ctx={ctx} r={shown} onEdit={() => setEdit(shown)} />
          : <p className="empty">Add a race to get a 12 week practice checklist, a carb load, a race morning timeline and fueling for every leg. Your daily plan changes over on its own as the race gets close.</p>}
      </div>
      {edit && <RaceForm ctx={ctx} race={edit} onClose={() => setEdit(null)} onSaved={setPick} />}
    </>
  );
}

function lines(r, rp, units) {
  const legs = rp.during.map(d => `${clock(d.start)}  ${LEG[d.sport]}, ${fmtDuration(d.seconds)}: ${d.high ? `${d.low} to ${d.high} g carbs an hour (${d.total} g), ${fluidSpan(d.fluid, units)} an hour${d.sodium ? `, ${d.sodium[0]} to ${d.sodium[1]} mg sodium an hour` : ''}` : 'nothing to take'}`);
  return [
    `${r.name}, ${D.label(r.date, { weekday: 'long', month: 'long', day: 'numeric' })}`,
    ...(rp.load ? ['', `CARB LOAD: ${rp.load.carbs} g carbs a day on ${rp.load.days.map(d => D.label(d, { weekday: 'long' })).join(' and ')}`] : []),
    '', 'BEFORE', ...rp.before.map(b => `${clock(b.t)}  ${b.title}, ${b.carbs} g carbs. ${b.text}`),
    '', 'RACE', ...legs,
    '', 'AFTER', `Within an hour: ${rp.after.protein} g protein and ${rp.after.carbs} g carbs. Drink 24 oz for every pound lost.`,
    '', `PACK: ${pack(rp)}`,
  ].join('\n');
}
const pack = rp => (!rp.carbs ? 'nothing extra for a race this short.' : [rp.pack.scoops && `${rp.pack.scoops} scoops of drink mix (40 g carbs each) for the bike`, rp.pack.runGels && `${rp.pack.runGels} gels for the run`, `plus 2 spare gels`].filter(Boolean).join(', ') + `. Gels only? Bring ${rp.pack.gels + 2}.`);

function Race({ ctx, r, onEdit }) {
  const { athlete, n, data, t, act } = ctx, [msg, setMsg] = useState('');
  const rp = racePlan(r, athlete, data.tests), todo = countdown(r), done = r.done || [];
  const tick = id => act(q(db.from('races').update({ done: done.includes(id) ? done.filter(x => x !== id) : [...done, id] }).eq('id', r.id)));
  const untested = [...new Set(rp.during.filter(d => d.high && !tested(data.tests, d.sport)).map(d => LEG[d.sport].toLowerCase()))];
  const copy = () => navigator.clipboard?.writeText(lines(r, rp, n.units)).then(() => setMsg('Copied.')).catch(() => setMsg("Couldn't copy on this device."));
  return (
    <div className="stack">
      <div className="panel">
        <div className="row between gap"><div><h2 className="race-name">{r.name}</h2><p className="muted">{RACES[r.type]?.[0]} · {D.label(r.date, { weekday: 'long', month: 'long', day: 'numeric' })} · about {mins(rp.seconds)}</p></div>
          <div className="row gap">{msg && <span className="ok small" role="status">{msg}</span>}<button className="btn sm" onClick={copy}>Copy as text</button><button className="btn sm" onClick={onEdit}>Edit</button></div></div>
        <div className="stats race-stats">
          <div className="stat"><span>Countdown</span><b>{away(daysTo(t, r.date))}</b></div>
          <div className="stat"><span>Carbs on course</span><b>{rp.carbs} g</b></div>
          <div className="stat"><span>Carb load</span><b>{rp.load ? `${rp.load.carbs} g a day` : 'Not needed'}</b>{rp.load && <small>{rp.load.days.map(d => D.label(d, { weekday: 'short' })).join(' and ')}</small>}</div>
          <div className="stat"><span>Finish</span><b>{clock(rp.finish)}</b></div>
        </div>
        {untested.length > 0 && <p className="small muted">The {untested.join(' and ')} numbers are held back until a carb test at that sport feels good. <button className="link" onClick={() => ctx.go('tests')}>Log a test</button></p>}
        {r.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</p>}
      </div>

      <div className="panel">
        <h2>Race morning</h2>
        <ul className="moments">{rp.before.map(b => <li key={b.t}><b>{clock(b.t)}</b><div><b>{b.title}: {b.carbs} g carbs</b><p className="muted">{b.text}</p></div></li>)}</ul>
        <h2>On course</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Leg</th><th>Time</th><th>Carbs an hour</th><th>Leg total</th><th>Fluid an hour</th><th>Sodium an hour</th></tr></thead>
          <tbody>{rp.during.map(d => <tr key={d.sport}><td><b>{LEG[d.sport]}</b></td><td>{clock(d.start)}, {fmtDuration(d.seconds)}</td>{d.high
            ? <><td>{d.low} to {d.high} g</td><td>{d.total} g</td><td>{fluidSpan(d.fluid, n.units)}</td><td>{d.sodium ? `${d.sodium[0]} to ${d.sodium[1]} mg` : ''}</td></> : <td colSpan={4} className="muted">Nothing to take</td>}</tr>)}</tbody>
        </table></div>
        <p className="small"><b>Pack:</b> {pack(rp)}</p>
        <h2>After</h2>
        <p>{rp.after.protein} g protein and {rp.after.carbs} g carbs within an hour. Then drink about {n.units === 'us' ? '24 oz for every pound' : '1.5 liters for every kilogram'} you lost, over a few hours.</p>
      </div>

      <div className="panel">
        <h2>{isLong(r) ? '12 week checklist' : 'Checklist'}</h2>
        {todo.map(x => (
          <label key={x.id} className={`buy${done.includes(x.id) ? ' got' : ''}`}><input type="checkbox" checked={done.includes(x.id)} onChange={() => tick(x.id)} />
            <span className="grow"><b>{x.title}</b><small>{x.text}</small></span><span className="muted">{D.label(x.date, { month: 'short', day: 'numeric' })}</span></label>
        ))}
      </div>
    </div>
  );
}

function RaceForm({ ctx, race, onClose, onSaved }) {
  const { athlete, act, t } = ctx;
  const [f, setF] = useState({ name: '', type: 'olympic', date: D.addDays(t, 84), start: '07:00', legs: {}, notes: '', ...race });
  const set = patch => setF({ ...f, ...patch });
  function save(e) {
    e.preventDefault();
    const row = { name: f.name.trim(), type: f.type, date: f.date, start: f.start, legs: f.legs, notes: f.notes.trim() }, id = race.id || crypto.randomUUID();
    act(q(race.id ? db.from('races').update(row).eq('id', id) : db.from('races').insert({ id, ...row, done: [], athlete_id: athlete.id })));
    onSaved(id); onClose();
  }
  async function remove() {
    if (!await ask(`Delete ${race.name}?`)) return;
    act(q(db.from('races').delete().eq('id', race.id)));
    onClose();
  }
  return (
    <Modal size="sm" title={race.id ? 'Edit race' : 'Add a race'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label>Race name<input value={f.name} onChange={e => set({ name: e.target.value })} required maxLength={60} /></label>
        <label>Type<select value={f.type} onChange={e => set({ type: e.target.value, legs: {} })}>{Object.entries(RACES).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select></label>
        <div className="grid2"><label>Date<input type="date" value={f.date} onChange={e => set({ date: e.target.value })} required /></label><label>Start time<input type="time" value={f.start} onChange={e => set({ start: e.target.value })} required /></label></div>
        <div><span className="lbl">Goal time for each leg (h:mm:ss)</span>
          <div className="grid3">{RACES[f.type][1].map(L => <label key={`${f.type}${L.sport}`}>{LEG[L.sport]}<ClockInput label={`${LEG[L.sport]} goal time`} placeholder={fmtDuration(L.s)} value={f.legs?.[L.sport] ?? ''} onChange={s => setF(cur => ({ ...cur, legs: { ...cur.legs, [L.sport]: s || undefined } }))} /></label>)}</div>
          <p className="small muted" style={{ marginTop: 6 }}>Blank legs use a typical time. Total now: {fmtDuration(raceSeconds(f))}</p></div>
        <label>Notes<textarea rows={3} value={f.notes} onChange={e => set({ notes: e.target.value })} placeholder="Aid stations, products on course, how it went" /></label>
        <div className="row gap">{race.id && <button type="button" className="btn ghost danger" onClick={remove}>Delete</button>}<span className="grow" /><button className="btn red">Save race</button></div>
      </form>
    </Modal>
  );
}

// --- Sweat and carb tests ---
const FEEL = ['', 'Had to stop', 'Bad', 'Okay', 'Good', 'No issues'];
export function Tests({ ctx }) {
  const { n, data, act, t, athlete } = ctx, u = n.units, [msg, setMsg] = useState(null);
  const tests = [...data.tests].sort((a, b) => (a.date < b.date ? 1 : -1));
  const cool = u === 'us' ? 79 : 26, unF = x => (u === 'us' ? x : (x * 9) / 5 + 32);
  const add = row => act(q(db.from('fuel_tests').insert({ ...row, athlete_id: athlete.id })));

  function sweat(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)), ml = x => (u === 'us' ? x * 29.57 : +x);
    const row = { kind: 'sweat', sport: f.sport, date: f.date, minutes: +f.minutes, pre_kg: toKg(+f.pre, u), post_kg: toKg(+f.post, u), drank_ml: ml(+f.drank || 0), urine_ml: ml(+f.urine || 0), temp_f: f.temp ? unF(+f.temp) : null, sodium_mg_l: +f.sodium || null };
    const r = sweatResult(row);
    if (r.rate <= 0 || r.rate > 4) return setMsg({ bad: true, kind: 'sweat', text: `That works out to ${r.rate} liters an hour, which can't be right. Check the weights and what you drank.` });
    add({ ...row, rate: r.rate });
    setMsg({ kind: 'sweat', text: `You sweat ${r.rate} L an hour and lost ${r.pct}% of your weight. Aim for ${fluidSpan(r.drink, u)} an hour in sessions like this${r.sodium ? `, with about ${num(round(r.sodium * 0.7, 50))} mg of sodium` : ''}.${r.pct > 2 ? ' That is more than 2% down, so drink earlier next time.' : ''}` });
    e.target.reset();
  }
  function carbs(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)), row = { kind: 'carb', sport: f.sport, date: f.date, minutes: +f.minutes, grams: (+f.gels || 0) * (+f.per || 25) + (+f.drink || 0) + (+f.solid || 0), comfort: +f.comfort, notes: f.notes.trim() };
    if (!row.grams) return setMsg({ bad: true, kind: 'carb', text: 'Enter what you took in.' });
    const r = carbResult(row);
    add({ ...row, rate: r.rate });
    setMsg({ kind: 'carb', text: `${r.rate} g an hour, ${FEEL[row.comfort].toLowerCase()}. ${row.comfort >= 4 ? `Your ${LEG[row.sport].toLowerCase()} plans now go up to this. Try ${r.next} g an hour next time.` : row.comfort === 3 ? 'Repeat the same amount until it feels easy.' : `Drop to ${r.next} g an hour and build back up.`}` });
    e.target.reset();
  }
  const num1 = x => (x == null ? '' : `${x.toFixed(1)} L`);
  const say = kind => msg?.kind === kind && <p className={msg.bad ? 'err' : 'ok'} role="status">{msg.text}</p>;
  const when = sports => <><label>Sport<select name="sport" defaultValue="bike">{sports.map(s => <option key={s} value={s}>{LEG[s]}</option>)}</select></label><label>Date<input name="date" type="date" defaultValue={t} max={t} required /></label><label>Minutes<input name="minutes" type="number" min="20" max="900" required /></label></>;
  return (
    <>
      <div className="panel">
        <h2>Your numbers</h2>
        <div className="table-wrap" style={{ marginTop: 10 }}><table>
          <thead><tr><th>Sport</th><th>Carbs your gut handles</th><th>Sweat rate, cool</th><th>Sweat rate, hot ({cool}°{u === 'us' ? 'F' : 'C'} and up)</th></tr></thead>
          <tbody>{['bike', 'run'].map(s => { const best = tested(data.tests, s); return <tr key={s}><td><b>{LEG[s]}</b></td><td>{best ? `${best} g an hour` : <span className="muted">No good test yet, so plans stop at {UNTESTED[n.experience] - (s === 'run' ? 10 : 0)} g an hour</span>}</td><td>{num1(sweatRate(data.tests, s, false)) || <span className="muted">Not tested</span>}</td><td>{num1(sweatRate(data.tests, s, true)) || <span className="muted">Not tested</span>}</td></tr>; })}</tbody>
        </table></div>
      </div>
      <div className="grid2" style={{ marginTop: 12 }}>
        <form className="panel stack" onSubmit={sweat}>
          <h2>Sweat test</h2>
          <p className="small muted">Use the bathroom, weigh yourself with little on, train about an hour, towel off and weigh again. Write down everything you drank.</p>
          <div className="grid3 tight">{when(['bike', 'run', 'swim'])}
            <label>Weight before, {wUnit(u)}<input name="pre" type="number" step="0.1" min="30" defaultValue={kgIn(n.weight_kg || 0, u) || ''} required /></label><label>Weight after, {wUnit(u)}<input name="post" type="number" step="0.1" min="30" required /></label><label>Drank, {u === 'us' ? 'oz' : 'ml'}<input name="drank" type="number" step="any" min="0" required /></label>
            <label>Peed, {u === 'us' ? 'oz' : 'ml'}<input name="urine" type="number" step="any" min="0" placeholder="0" /></label><label>Temperature, °{u === 'us' ? 'F' : 'C'}<input name="temp" type="number" /></label><label>Sweat sodium, mg/L<input name="sodium" type="number" min="100" max="3000" placeholder="lab patch" /></label></div>
          {say('sweat')}<button className="btn ink" style={{ justifySelf: 'start' }}>Save sweat test</button>
        </form>
        <form className="panel stack" onSubmit={carbs}>
          <h2>Carb test</h2>
          <p className="small muted">On a long session at race effort, take a set amount every 20 minutes. Start near what you use now and go up 10 g an hour each time it feels fine.</p>
          <div className="grid3 tight">{when(['bike', 'run'])}
            <label>Gels<input name="gels" type="number" min="0" step="0.5" /></label><label>Carbs in each gel, g<input name="per" type="number" min="1" defaultValue="25" /></label><label>Carbs from drinks, g<input name="drink" type="number" min="0" step="any" /></label>
            <label>Carbs from solid food, g<input name="solid" type="number" min="0" step="any" /></label><label>How your stomach felt<select name="comfort" defaultValue="4">{[5, 4, 3, 2, 1].map(i => <option key={i} value={i}>{FEEL[i]}</option>)}</select></label><label>Notes<input name="notes" maxLength={200} placeholder="Products, heat" /></label></div>
          {say('carb')}<button className="btn ink" style={{ justifySelf: 'start' }}>Save carb test</button>
        </form>
      </div>
      {tests.length > 0 && <div className="panel" style={{ marginTop: 12 }}><h2>History</h2>
        <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Date</th><th>Test</th><th>Sport</th><th>Result</th><th>Details</th><th /></tr></thead>
          <tbody>{tests.map(x => <tr key={x.id}><td>{D.label(x.date, { month: 'short', day: 'numeric', year: 'numeric' })}</td><td>{x.kind === 'sweat' ? 'Sweat' : 'Carbs'}</td><td>{LEG[x.sport]}</td><td><b>{x.kind === 'sweat' ? `${x.rate} L an hour` : `${x.rate} g an hour`}</b></td>
            <td className="wrap">{x.kind === 'sweat' ? [mins(x.minutes * 60), `drank ${fluid(x.drank_ml, u)}`, x.temp_f && `${Math.round(u === 'us' ? x.temp_f : ((x.temp_f - 32) * 5) / 9)}°`, x.sodium_mg_l && `${x.sodium_mg_l} mg/L sodium`].filter(Boolean).join(', ') : [mins(x.minutes * 60), `${x.grams} g`, FEEL[x.comfort].toLowerCase(), x.notes].filter(Boolean).join(', ')}</td>
            <td><button className="icon-btn" aria-label="Delete this test" onClick={async () => await ask('Delete this test?') && act(q(db.from('fuel_tests').delete().eq('id', x.id)))}><Icon name="close" size={15} /></button></td></tr>)}</tbody></table></div></div>}
    </>
  );
}
