import { useEffect, useMemo, useRef, useState } from 'react';
import { db, q } from './db.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { Modal } from './ui.jsx';
import { MEALS, addUp, clock, mealLevel, round } from './fuel.js';
import { byBarcode, foodOf, helping, logItem, logPlain, logRecipe, matchRecipes, nice, parseMeal, plates, qty, rowText, searchFoods, searchPackaged, searchRecipes, unitsOf } from './food.js';
import { Level, Meter, num } from './fuelui.jsx';
import { watch } from './barcode.js';

const NONE = [0, 0, 0, 0, 0, 0];
const facts = v => `${num(v[0])} kcal · ${Math.round(v[3])} g carbs · ${Math.round(v[1])} g protein · ${Math.round(v[2])} g fat`;
const start = f => { const { q, u } = helping(f); return logItem(f, '', q, u); };
const favId = x => String(x.i ?? x.id).replace('recipe:', ''); // log rows carry i, foods and recipes id
const same = x => { const s = JSON.stringify(x); return y => JSON.stringify(y) === s; };

// Log what was eaten at one meal, or see what would fit it.
export default function LogModal({ ctx, date, meal, view: first, onClose }) {
  const { n, kit, edit, tweak } = ctx;
  const [key, setKey] = useState(meal);
  const [view, setView] = useState(first || 'log');
  const p = ctx.plan(date);
  const during = { key: 'during', name: 'During training', extra: !p.during, c: p.during, p: 0, f: 0, k: p.during * 4, items: p.items.filter(x => x.m === 'during'), eaten: p.eatenDuring };
  const m = key === 'during' ? during : p.meals.find(x => x.key === key) || { key, name: MEALS[key]?.[0] || 'Snack', c: 0, p: 0, f: 0, k: 0, items: [], eaten: NONE, extra: true };
  const slots = [...p.meals.map(x => [x.key, `${x.name}, ${clock(x.t)}`]), ...Object.entries(MEALS).filter(([k]) => !p.meals.some(x => x.key === k)).map(([k, [name]]) => [k, name]), ['during', 'During training']];

  const add = items => edit(date, r => ({ ...r, items: [...r.items, ...items.map(x => ({ ...x, m: key }))], skipped: r.skipped.filter(k => k !== key) }));
  const swap = (x, next) => edit(date, r => { const i = r.items.findIndex(same(x)); return { ...r, items: r.items.flatMap((y, j) => (j === i ? (next ? [next] : []) : [y])) }; });
  const fav = async x => {
    const id = favId(x), recipe = kit.recipes.some(r => r.id === id);
    if (n.favs.includes(id)) return tweak({ favs: n.favs.filter(y => y !== id) });
    if (!recipe && !kit.byId[id]) { const f = x.i ? foodOf(x, kit.byId) : x; await saveOwn(ctx, 'food', { n: f.n, v: f.v, u: f.u }, id); } // keep a packaged food, or the favorite would point at nothing
    tweak({ favs: [...n.favs, id] });
  };

  return (
    <Modal size="tall" title={`${m.name}, ${D.label(date, { weekday: 'long', month: 'short', day: 'numeric' })}`} onClose={onClose}
      actions={<select className="meal-pick" aria-label="Meal" value={key} onChange={e => setKey(e.target.value)}>{slots.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}>
      {m.extra ? <p className="muted">There is no target for this slot today. What you log still counts toward the day.</p> : <div className="meters">
        <Meter name="Calories" eaten={m.eaten[0]} goal={m.k} unit="" /><Meter name="Carbs" eaten={m.eaten[3]} goal={m.c} />
        {key !== 'during' && <><Meter name="Protein" eaten={m.eaten[1]} goal={m.p} /><Meter name="Fat" eaten={m.eaten[2]} goal={m.f} /></>}
      </div>}
      <div className="tabs">
        <button className={view === 'log' ? 'on' : ''} onClick={() => setView('log')}>Log food</button>
        <button className={view === 'ideas' ? 'on' : ''} onClick={() => setView('ideas')}>What to eat</button>
      </div>
      {view === 'log' ? (
        <div className="log-grid">
          <Finder key={key} ctx={ctx} add={add} fav={fav} during={key === 'during'} />
          <Eaten ctx={ctx} m={m} swap={swap} add={add} fav={fav} />
        </div>
      ) : <Ideas ctx={ctx} p={p} m={m} add={add} date={date} onLogged={() => setView('log')} />}
    </Modal>
  );
}

// Save something of the athlete's own (food, meal or recipe) and return its id.
export async function saveOwn(ctx, kind, data, id = crypto.randomUUID()) {
  await ctx.act(q(db.from('recipes').insert({ id, athlete_id: ctx.athlete.id, kind, data })));
  return id;
}

function Row({ name, sub, onAdd, onFav, faved, onRemove, added }) {
  return (
    <div className="food-row">
      <button className="food-main" onClick={onAdd}><b>{name}</b><small>{sub}</small></button>
      {onFav && <button className={`icon-btn heart${faved ? ' on' : ''}`} aria-pressed={faved} aria-label={`Favorite ${name}`} onClick={onFav}><Icon name="heart" /></button>}
      {onRemove && <button className="icon-btn" aria-label={`Delete ${name}`} onClick={onRemove}><Icon name="close" size={15} /></button>}
      <button className="btn sm" aria-label={`Add ${name}`} onClick={onAdd}>{added || 'Add'}</button>
    </div>
  );
}

// Find food by typing, scanning, or picking something eaten before.
function Finder({ ctx, add, fav, during }) {
  const { n, kit, data, act } = ctx;
  const [text, setText] = useState('');
  const [list, setList] = useState(during ? 'sport' : 'recent');
  const [web, setWeb] = useState(null); // online results: 'busy', { err } or a list
  const [scan, setScan] = useState(false);
  const [note, setNote] = useState('');
  const typed = text.trim();
  const read = useMemo(() => (typed ? parseMeal(typed, kit.foods) : []), [typed, kit]);
  const asMeal = read.length > 1 || (read[0]?.food && /^(\d|[½¼¾⅓⅔]|(a|an|one|two|three|four|half)\s)/i.test(typed)); // reads like a meal, not a search
  const found = typed && !asMeal ? searchFoods(typed, kit.foods, 14) : [];
  const dishes = typed.length > 2 && !asMeal ? searchRecipes(typed, kit).filter(r => r.t.toLowerCase().includes(typed.toLowerCase().split(' ')[0])).slice(0, 4) : [];
  const put = (items, label) => { add(items); setText(''); setWeb(null); setNote(`Added ${label}.`); };
  const faved = x => n.favs.includes(favId(x));

  const recent = useMemo(() => {
    const seen = {};
    for (const d of Object.values(data.days).sort((a, b) => (a.date < b.date ? 1 : -1))) for (const x of [...(d.items || [])].reverse()) if (!/^(plan|quick)$/.test(x.i)) seen[x.i] ||= x;
    return Object.values(seen).slice(0, 25);
  }, [data]);
  const favs = n.favs.map(id => kit.byId[id] || kit.recipes.find(r => r.id === id)).filter(Boolean);
  const sport = kit.foods.filter(f => f.a === 'F');
  const mine = kit.foods.filter(f => f.mine);
  const drop = id => act(q(db.from('recipes').delete().eq('id', id)));
  const foodRow = f => { const x = start(f); return <Row key={f.id} name={f.n} sub={`${qty(x.q, x.u)}${f.size && x.u === 'serving' ? ` (${f.size})` : ''} · ${facts(x.v)}`} onAdd={() => put([x], f.n)} onFav={() => fav(f)} faved={faved(f)} onRemove={f.mine ? () => drop(f.id) : undefined} />; };
  const dishRow = r => <Row key={r.id} name={r.t} sub={`1 serving · ${facts(r.v)}`} onAdd={() => put([logRecipe(r, '')], r.t)} onFav={() => fav(r)} faved={faved(r)} />;

  async function lookOnline() {
    setWeb('busy');
    setWeb(await searchPackaged(typed).catch(e => ({ err: e.message })));
  }
  function submit(e) {
    e.preventDefault();
    const items = read.filter(x => x.food).map(x => logItem(x.food, '', x.q, x.u));
    if (asMeal && items.length) put(items, items.length > 1 ? `${items.length} foods` : items[0].n);
    else if (!found.length && typed) lookOnline();
  }

  return (
    <div className="stack">
      <form className="row gap find" onSubmit={submit}>
        <input value={text} onChange={e => { setText(e.target.value); setWeb(null); setNote(''); }} aria-label="What did you eat?" placeholder="Type a food, or a whole meal: 2 eggs and toast with peanut butter" enterKeyHint="done" autoComplete="off" />
        <button type="button" className="btn" onClick={() => setScan(true)}><Icon name="barcode" />Scan</button>
      </form>
      {note && !typed && <p className="ok small" role="status">{note} Change the amount on the right if it was more or less.</p>}

      {asMeal && (
        <div className="stack">
          <div className="food-list">{read.map((x, i) => (
            <div key={i} className="food-row"><span className="food-main">{x.food
              ? <><b>{rowText(logItem(x.food, '', x.q, x.u))}</b><small>{facts(logItem(x.food, '', x.q, x.u).v)}{x.guess && `. Closest match for "${x.text}"`}</small></>
              : <><b>{x.text}</b><small>Not found. Search for it on its own, or use quick add.</small></>}</span></div>
          ))}</div>
          {read.some(x => x.food) && <button className="btn red" onClick={submit}>Add {read.filter(x => x.food).length > 1 ? `all ${read.filter(x => x.food).length}` : 'it'}</button>}
        </div>
      )}
      {typed && !asMeal && <>
        {(found.length > 0 || dishes.length > 0) && <div className="food-list tall">{found.map(foodRow)}{dishes.map(dishRow)}</div>}
        {!found.length && !dishes.length && !web && <p className="muted small">Not in the built-in list.</p>}
        {!web && <button className="btn" onClick={lookOnline}><Icon name="search" />Search packaged foods for "{typed}"</button>}
        {web === 'busy' && <p className="muted" role="status">Searching…</p>}
        {web?.err && <p className="err">{web.err}</p>}
        {Array.isArray(web) && (web.length ? <><div className="food-list tall">{web.map(foodRow)}</div><p className="small muted">From Open Food Facts, a free public database people add to. Check the numbers against your label.</p></>
          : <p className="muted small">No packaged food matched. Use quick add, or create it once under My foods.</p>)}
      </>}

      {!typed && <>
        <div className="chips" role="group" aria-label="Lists">
          {[['recent', 'Recent'], ['favs', 'Favorites'], ['meals', 'Saved meals'], ['mine', 'My foods'], ['sport', 'Gels and drinks']].map(([k, l]) => (
            <button key={k} className={`chip-btn${list === k ? ' on' : ''}`} aria-pressed={list === k} onClick={() => setList(k)}>{l}</button>))}
        </div>
        <div className="food-list tall">
          {list === 'recent' && recent.map(x => <Row key={x.i} name={x.n} sub={`${qty(x.q, x.u)} · ${facts(x.v)}`} onAdd={() => put([x], x.n)} onFav={() => fav(x)} faved={faved(x)} />)}
          {list === 'favs' && favs.map(f => (f.ing ? dishRow(f) : foodRow(f)))}
          {list === 'meals' && kit.meals.map(s => <Row key={s.id} name={s.n} sub={`${s.items.length} foods · ${facts(addUp(s.items.map(x => x.v)))}`} onAdd={() => put(s.items, s.n)} onRemove={() => drop(s.id)} />)}
          {list === 'mine' && mine.map(foodRow)}
          {list === 'sport' && sport.map(foodRow)}
          {!{ recent, favs, meals: kit.meals, mine, sport }[list].length && <p className="small muted" style={{ padding: 12 }}>
            {{ recent: 'Foods you log show up here.', favs: 'Tap the heart on a food or recipe to keep it here.', meals: 'Log a meal, then press Save as a meal to log it in one tap next time.', mine: 'Create a food below and it stays here.' }[list]}</p>}
        </div>
        <QuickAdd put={put} />
        <NewFood ctx={ctx} put={put} />
      </>}
      {scan && <Scanner ctx={ctx} onFood={f => { put([start(f)], f.n); setScan(false); }} onClose={() => setScan(false)} />}
    </div>
  );
}

const macrosFrom = f => ['kcal', 'p', 'f', 'c', 'fi', 'na'].map(k => Math.max(0, +f[k] || 0));
const withKcal = v => [v[0] || 4 * v[1] + 9 * v[2] + 4 * v[3], ...v.slice(1)]; // calories follow from the macros when left blank
const MacroBoxes = ({ more }) => <div className="grid4 tight">
  <label>Carbs, g<input name="c" type="number" min="0" step="any" inputMode="decimal" /></label><label>Protein, g<input name="p" type="number" min="0" step="any" inputMode="decimal" /></label>
  <label>Fat, g<input name="f" type="number" min="0" step="any" inputMode="decimal" /></label><label>Calories<input name="kcal" type="number" min="0" step="any" inputMode="decimal" placeholder="worked out" /></label>
  {more && <><label>Fiber, g<input name="fi" type="number" min="0" step="any" inputMode="decimal" /></label><label>Sodium, mg<input name="na" type="number" min="0" step="any" inputMode="decimal" /></label></>}
</div>;

function QuickAdd({ put }) {
  function save(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)), v = withKcal(macrosFrom(f));
    if (!v[0]) return;
    put([logPlain('quick', f.n.trim() || 'Quick add', '', v)], f.n.trim() || 'quick add');
    e.target.reset();
  }
  return <details className="more"><summary>Quick add macros</summary>
    <form className="stack" onSubmit={save}><MacroBoxes /><div className="row gap"><input name="n" placeholder="Name (optional)" aria-label="Name" className="grow" style={{ width: 'auto' }} /><button className="btn sm ink">Add</button></div></form></details>;
}
function NewFood({ ctx, put }) {
  async function save(e) {
    e.preventDefault();
    const form = e.target, f = Object.fromEntries(new FormData(form)), g = +f.g || 100, v = withKcal(macrosFrom(f));
    if (!v[0]) return;
    const food = { n: f.n.trim(), v: v.map(x => (x / g) * 100), u: { [f.u.trim().toLowerCase() || 'serving']: g } };
    const id = await saveOwn(ctx, 'food', food);
    put([start({ ...food, id })], food.n);
    form.reset();
  }
  return <details className="more"><summary>Create a food</summary>
    <form className="stack" onSubmit={save}>
      <div className="grid3 tight"><label>Name<input name="n" required maxLength={80} /></label><label>Serving is called<input name="u" placeholder="serving, bar, bowl" maxLength={20} /></label><label>Grams in a serving<input name="g" type="number" min="1" step="any" placeholder="if you know it" /></label></div>
      <p className="small muted">Numbers for one serving, from the label:</p><MacroBoxes more /><button className="btn sm ink" style={{ justifySelf: 'start' }}>Save and add</button></form></details>;
}

// What is logged for this meal, with amounts that can still be changed.
function Eaten({ ctx, m, swap, add, fav }) {
  const { n, kit } = ctx, [named, setNamed] = useState(false);
  async function keep(e) {
    e.preventDefault();
    await saveOwn(ctx, 'meal', { n: new FormData(e.target).get('n').trim(), items: m.items.map(({ m: _, ...x }) => x) });
    setNamed(false);
  }
  return (
    <div className="stack">
      <h3>{m.items.length ? 'In this meal' : 'Nothing logged yet'}</h3>
      {!m.items.length && <p className="small muted">Add food on the left. If you ate what the plan said, one tap logs it.</p>}
      {m.items.map((x, i) => {
        const food = foodOf(x, kit.byId), plain = /^(plan|quick)$/.test(x.i);
        return (
          <div key={`${i}${x.i}${x.q}${x.u}`} className="ate-row">
            <div className="row between"><b>{x.n}</b><span className="row">
              {!plain && <button className={`icon-btn heart${n.favs.includes(favId(x)) ? ' on' : ''}`} aria-pressed={n.favs.includes(favId(x))} aria-label={`Favorite ${x.n}`} onClick={() => fav(x)}><Icon name="heart" size={16} /></button>}
              <button className="icon-btn" aria-label={`Remove ${x.n}`} onClick={() => swap(x)}><Icon name="close" size={15} /></button></span></div>
            <div className="row gap amount">{!plain && <>
              <input type="number" min="0" step="any" inputMode="decimal" aria-label={`Amount of ${x.n}`} defaultValue={x.q} onBlur={e => +e.target.value > 0 && +e.target.value !== x.q && swap(x, logItem(food, x.m, +e.target.value, x.u))} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
              <select aria-label={`Unit for ${x.n}`} value={x.u} onChange={e => swap(x, logItem(food, x.m, e.target.value === 'g' ? round(x.g, 1) : e.target.value === 'oz' ? round(x.g / 28.35, 0.5) || 1 : 1, e.target.value))}>{Object.keys(unitsOf(food)).map(u => <option key={u}>{u}</option>)}</select></>}
              <small className="muted">{facts(x.v)}</small></div>
          </div>
        );
      })}
      {!m.items.length && m.k > 0 && <button className="btn" onClick={() => add([logPlain('plan', 'Ate as planned', m.key, [m.k, m.p, m.f, m.c, 0, 0])])}>Ate as planned</button>}
      {m.items.length > 1 && (named
        ? <form className="row gap" onSubmit={keep}><input name="n" aria-label="Name for this meal" placeholder="Name, like Usual breakfast" required maxLength={60} autoFocus className="grow" style={{ width: 'auto' }} /><button className="btn sm ink">Save</button></form>
        : <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setNamed(true)}>Save as a meal</button>)}
    </div>
  );
}

// Recipes and plates sized to land on what this meal still needs.
function Ideas({ ctx, p, m, add, date, onLogged }) {
  const { n, kit } = ctx, [turn, setTurn] = useState(0);
  const left = m.items.length ? { ...m, c: Math.max(0, m.c - m.eaten[3]), p: Math.max(0, m.p - m.eaten[1]), f: Math.max(0, m.f - m.eaten[2]), k: Math.max(0, m.k - m.eaten[0]) } : m;
  if (m.extra) return <p className="empty">This slot has no target today. Pick another meal above, or log what you like here.</p>;
  if (m.items.length && left.k < 80) return <p className="empty">This meal is covered.</p>;
  const seed = `${date}${turn || ''}`, recipes = matchRecipes(left, n, kit, p, seed, 6), simple = m.key === 'during' ? [] : plates(left, n, kit, p, seed, 4);
  const log = items => { add(items); onLogged(); };
  return (
    <div className="stack">
      <div className="row between gap"><p className="muted">{m.items.length ? 'Still to go' : 'Sized for this'}: {left.c} g carbs{left.p > 0 && `, ${Math.round(left.p)} g protein`}{left.f > 0 && `, ${Math.round(left.f)} g fat`}.{m.note && ` ${m.note}`}</p>
        <button className="btn sm" onClick={() => setTurn(turn + 1)}><Icon name="refresh" size={16} />More ideas</button></div>
      {simple.length > 0 && <><h3 className="menu-h">Simple plates</h3>
        <div className="idea-grid">{simple.map((x, i) => (
          <div key={i} className="idea"><Level level={mealLevel(x.v[3], p.kg)} /><ul>{x.items.map(y => <li key={y.i}>{rowText(y)}</li>)}</ul><small className="muted">{facts(x.v)}</small>
            <button className="btn sm" onClick={() => log(x.items)}>Log it</button></div>))}</div></>}
      <h3 className="menu-h">Recipes</h3>
      <div className="idea-grid">{recipes.map(({ r, x, v }) => (
        <div key={r.id} className="idea">{m.key !== 'during' && <Level level={mealLevel(v[3], p.kg)} />}
          <button className="plain idea-name" onClick={() => ctx.openRecipe(r, { x, date, meal: m.key })}>{r.t}</button>
          <small>{nice(x)} serving{x > 1 ? 's' : ''}{r.url ? ' · Run Fast. Eat Slow.' : ` · ${r.min} min`}</small><small className="muted">{facts(v)}</small>
          <button className="btn sm" onClick={() => log([logRecipe(r, m.key, x)])}>Log it</button></div>))}</div>
      {!recipes.length && !simple.length && <p className="empty">Nothing fits your food rules here. Loosen them in Setup, or log your own food.</p>}
    </div>
  );
}

// Point the camera at a barcode, or type its digits.
function Scanner({ ctx, onFood, onClose }) {
  const video = useRef(), stop = useRef(() => {});
  const [msg, setMsg] = useState('Starting the camera…');
  const [food, setFood] = useState(null), [blind, setBlind] = useState(false); // blind: no camera, or not allowed
  async function look(code) {
    stop.current(); setFood(null); setMsg(`Looking up ${code}…`);
    try {
      const f = await byBarcode(code.length === 13 ? code.replace(/^0(?=\d{12}$)/, '') : code);
      if (f) { setFood(f); setMsg(''); return; }
      setMsg(`${code} isn't in the database. Close this and use Create a food, and it's saved for next time.`);
    } catch (e) { setMsg(e.message); }
    if (video.current?.srcObject) setTimeout(() => { if (video.current) stop.current = watch(video.current, look); }, 2500);
  }
  useEffect(() => {
    let stream, live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!live) return stream.getTracks().forEach(x => x.stop());
        video.current.srcObject = stream;
        await video.current.play();
        setMsg('Hold the barcode level, filling about half the picture.');
        stop.current = watch(video.current, look);
      } catch { if (live) { setBlind(true); setMsg("The camera isn't available. Type the digits under the bars instead."); } }
    })();
    return () => { live = false; stop.current(); stream?.getTracks().forEach(x => x.stop()); };
  }, []);
  const x = food && start(food);
  return (
    <Modal size="sm" title="Scan a barcode" onClose={onClose}>
      <div className="scan" hidden={blind}><video ref={video} playsInline muted /><i /></div>
      {msg && <p role="status">{msg}</p>}
      {food && <div className="food-row found"><span className="food-main"><b>{food.n}</b><small>{qty(x.q, x.u)}{food.size && ` (${food.size})`} · {facts(x.v)}</small></span><button className="btn red sm" onClick={() => onFood(food)}>Add</button></div>}
      <form className="row gap" onSubmit={e => { e.preventDefault(); const code = new FormData(e.target).get('code').replace(/\D/g, ''); if (code.length > 5) look(code); }}>
        <input name="code" inputMode="numeric" aria-label="Barcode digits" placeholder="Or type the barcode digits" className="grow" style={{ width: 'auto' }} /><button className="btn">Look up</button></form>
      <p className="small muted">Looked up in Open Food Facts, a free public database. Check the numbers against your label.</p>
    </Modal>
  );
}
