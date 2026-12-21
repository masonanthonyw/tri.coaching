import { useState } from 'react';
import { db, q } from './db.js';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { Modal, ask } from './ui.jsx';
import { clock, mealLevel, refKg } from './fuel.js';
import { SLOTS, allowed, groceries, kitchen, logRecipe, measure, nice, say, searchFoods, searchRecipes, tidy, unitsOf } from './food.js';
import { Level, num } from './fuelui.jsx';
import { saveOwn } from './FuelLog.jsx';

const facts = v => `${num(v[0])} kcal · ${Math.round(v[3])} g carbs · ${Math.round(v[1])} g protein · ${Math.round(v[2])} g fat`;
const line = (food, g, note) => { const { u, q: n } = measure(food, g); return `${u === 'g' && n < 2 ? `a pinch of ${food.n.toLowerCase()}` : say(n, u, food.n)}${note ? `, ${note}` : ''}`; };
const PORTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

// Eight picks that change every Monday, spread across meals.
function weekly(kit, n, t) {
  const week = Math.floor(D.parse(D.monday(t)) / 6048e5), fit = kit.recipes.filter(r => allowed(r.x, n));
  const pick = (slot, i) => { const xs = fit.filter(r => r.for[0] === slot); return xs[(week * 3 + i) % (xs.length || 1)]; };
  return [...new Set([pick('breakfast', 0), pick('dinner', 0), pick('recovery', 0), pick('lunch', 0), pick('breakfast', 1), pick('dinner', 1), pick('snack', 1), pick('lunch', 1)])].filter(Boolean);
}

export default function Recipes({ ctx }) {
  const { n, kit, t } = ctx;
  const [text, setText] = useState(''), [slot, setSlot] = useState(''), [only, setOnly] = useState(''), [edit, setEdit] = useState(null);
  const hidden = kit.recipes.filter(r => !allowed(r.x, n)).length;
  const list = searchRecipes(text, kit).filter(r => allowed(r.x, n) && (!slot || r.for.includes(slot)) && (!only || (only === 'favs' ? n.favs.includes(r.id) : only === 'rfes' ? r.url : r.mine)));
  const plain = !text && !slot && !only;
  const card = r => <Card key={r.id} ctx={ctx} r={r} />;
  return (
    <>
      <div className="toolbar">
        <input type="search" className="recipe-search" aria-label="Search recipes" placeholder="Search by name or ingredient" value={text} onChange={e => setText(e.target.value)} />
        <button className="btn red" onClick={() => setEdit({})}><Icon name="plus" size={16} />New recipe</button>
      </div>
      <div className="chips filter">
        {[['', 'All'], ...Object.entries(SLOTS)].map(([k, l]) => <button key={k} className={`chip-btn${slot === k ? ' on' : ''}`} aria-pressed={slot === k} onClick={() => setSlot(k)}>{l}</button>)}
        <span className="chip-gap" />
        {[['favs', 'Favorites'], ['rfes', 'Run Fast. Eat Slow.'], ['mine', 'Mine']].map(([k, l]) => <button key={k} className={`chip-btn${only === k ? ' on' : ''}`} aria-pressed={only === k} onClick={() => setOnly(only === k ? '' : k)}>{l}</button>)}
      </div>
      {plain && <><h2 className="fuel-h">Recipes of the week</h2><div className="recipe-grid">{weekly(kit, n, t).map(card)}</div><h2 className="fuel-h">All recipes</h2></>}
      <div className="recipe-grid">{list.map(card)}</div>
      {!list.length && <p className="empty">{only === 'favs' ? 'Tap the heart on a recipe to keep it here.' : only === 'mine' ? 'Press New recipe to add your own. Macros are worked out from the ingredients.' : 'No recipes match. Try one ingredient, like salmon or oats.'}</p>}
      {hidden > 0 && <p className="small muted" style={{ marginTop: 12 }}>{hidden} hidden by your food rules in Setup.</p>}
      {edit && <Editor ctx={ctx} recipe={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function Card({ ctx, r }) {
  return (
    <button className="recipe" onClick={() => ctx.openRecipe(r)}>
      <span className="row between"><Level level={mealLevel(r.v[3], refKg(ctx.n))} />{ctx.n.favs.includes(r.id) && <span className="heart on"><Icon name="heart" size={15} /></span>}</span>
      <b>{r.t}</b>
      <span className="recipe-v"><span><b>{Math.round(r.v[3])}</b> carbs</span><span><b>{Math.round(r.v[1])}</b> protein</span><span><b>{Math.round(r.v[2])}</b> fat</span><span><b>{Math.round(r.v[0])}</b> kcal</span></span>
      <small className="muted">{r.url ? 'Run Fast. Eat Slow.' : `${r.min} min`}{r.y > 1 && ` · makes ${r.y}`}{r.mine && ' · yours'}</small>
    </button>
  );
}

// One recipe: scale the batch, log a portion, or send it to the grocery list.
export function RecipeModal({ ctx, r, x: portion = 1, date, meal, onClose }) {
  const { n, kit, edit, tweak, act } = ctx;
  const [make, setMake] = useState(r.y), [x, setX] = useState(portion), [day, setDay] = useState(date || ctx.t), [key, setKey] = useState(meal || ''), [msg, setMsg] = useState(''), [change, setChange] = useState(false);
  const meals = ctx.plan(day).meals, best = meals.find(m => r.for.some(s => m.key.startsWith(s))) || meals[0], to = meals.some(m => m.key === key) ? key : best?.key;
  const fav = n.favs.includes(r.id), v = tidy(r.v.map(y => y * x));
  const log = async () => { await edit(day, d => ({ ...d, items: [...d.items, logRecipe(r, to, x)], skipped: d.skipped.filter(k => k !== to) })); setMsg(`Logged to ${meals.find(m => m.key === to).name.toLowerCase()}, ${D.label(day)}.`); };
  const shop = async () => { const cart = n.cart || []; await tweak({ cart: cart.some(c => c.r === r.id) ? cart.map(c => (c.r === r.id ? { ...c, x: c.x + make } : c)) : [...cart, { r: r.id, x: make }] }); setMsg('Added to your grocery list.'); };
  async function remove() {
    if (!await ask(`Delete ${r.t}?`)) return;
    await act(q(db.from('recipes').delete().eq('id', r.id)));
    onClose();
  }
  if (change) return <Editor ctx={ctx} recipe={r} onClose={onClose} />;
  return (
    <Modal title={r.t} onClose={onClose} actions={<button className={`icon-btn heart${fav ? ' on' : ''}`} aria-pressed={fav} aria-label="Favorite" onClick={() => tweak({ favs: fav ? n.favs.filter(i => i !== r.id) : [...n.favs, r.id] })}><Icon name="heart" /></button>}
      footer={<>{r.mine && <><button className="btn sm ghost" onClick={() => setChange(true)}>Edit</button><button className="btn sm ghost danger" onClick={remove}>Delete</button></>}
        {msg && <span className="ok small" role="status">{msg}</span>}<span className="grow" /><button className="btn sm" onClick={shop}>Add to groceries</button></>}>
      <div className="recipe-top">
        <div className="stats">{[['Calories', 0, ''], ['Carbs', 3, ' g'], ['Protein', 1, ' g'], ['Fat', 2, ' g'], ['Fiber', 4, ' g'], ['Sodium', 5, ' mg']].map(([name, i, u]) => <div key={name} className="stat"><span>{name}</span><b>{num(v[i])}{u}</b></div>)}</div>
        <p className="small muted">For {nice(x)} serving{x > 1 && 's'}{r.url && ', estimated from the ingredient list'}. <Level level={mealLevel(v[3], refKg(n))} /></p>
        {r.why && <p>{r.why}</p>}
        <div className="row gap log-line">
          <select aria-label="Portion" value={x} onChange={e => setX(+e.target.value)}>{[...new Set([...PORTIONS, portion])].sort((a, b) => a - b).map(y => <option key={y} value={y}>{nice(y)} serving{y > 1 ? 's' : ''}</option>)}</select>
          <select aria-label="Meal" value={to} onChange={e => setKey(e.target.value)}>{meals.map(m => <option key={m.key} value={m.key}>{m.name}, {clock(m.t)}</option>)}</select>
          <input type="date" aria-label="Day" value={day} onChange={e => e.target.value && setDay(e.target.value)} />
          <button className="btn red" onClick={log}>Log it</button>
        </div>
      </div>
      <div className="recipe-body">
        <div>
          <div className="row between"><h3>Ingredients</h3><span className="row gap"><button className="btn sm" aria-label="Fewer servings" disabled={make <= 1} onClick={() => setMake(make - 1)}><Icon name="minus" size={14} /></button><span>Makes {make}</span><button className="btn sm" aria-label="More servings" onClick={() => setMake(make + 1)}><Icon name="plus" size={14} /></button></span></div>
          <ul className="ings">{r.ing.filter(([id]) => kit.byId[id]).map(([id, g, note], i) => <li key={i}>{line(kit.byId[id], (g * make) / r.y, note)}</li>)}</ul>
        </div>
        <div>
          <h3>Directions</h3>
          {r.url ? <p>The method is on the original page. <a href={r.url} target="_blank" rel="noreferrer">Open the recipe</a></p> : <ol className="steps">{(r.do || []).map((s, i) => <li key={i}>{s}</li>)}</ol>}
          {r.by && <p className="small muted">From {r.by}, free to read online. The servings and nutrition here are estimates.</p>}
          {!r.url && !r.do?.length && <p className="muted">No directions saved.</p>}
        </div>
      </div>
    </Modal>
  );
}

// Build a recipe from the food list; the macros follow from the ingredients.
function Editor({ ctx, recipe, onClose }) {
  const { kit, n, act } = ctx;
  const [f, setF] = useState({ t: recipe.t || '', y: recipe.y || 2, min: recipe.min || 20, for: recipe.for || ['dinner'], ing: recipe.ing || [], do: (recipe.do || []).join('\n') });
  const [text, setText] = useState(''), [err, setErr] = useState('');
  const set = patch => { setF({ ...f, ...patch }); setErr(''); };
  const [made] = f.ing.length ? kitchen([...kit.foods.filter(x => x.mine).map(({ id, ...data }) => ({ id, kind: 'food', data })), { id: 'new', kind: 'recipe', data: { ...f, do: [] } }]).recipes : [null];
  const add = food => { const [u] = Object.keys(food.u); set({ ing: [...f.ing, [food.id, food.u[u]]] }); setText(''); };
  const amend = (i, g) => set({ ing: f.ing.map((x, j) => (j === i ? [x[0], g, ...x.slice(2)] : x)) });
  async function save() {
    if (!f.t.trim() || !f.ing.length) return setErr('Give it a name and at least one ingredient.');
    const data = { t: f.t.trim(), y: Math.max(1, +f.y || 1), min: +f.min || 0, for: f.for.length ? f.for : ['dinner'], ing: f.ing, do: f.do.split('\n').map(s => s.trim()).filter(Boolean) };
    if (recipe.id) await act(q(db.from('recipes').update({ data }).eq('id', recipe.id))); else await saveOwn(ctx, 'recipe', data);
    onClose();
  }
  return (
    <Modal title={recipe.id ? 'Edit recipe' : 'New recipe'} onClose={onClose} footer={<>{err && <span className="err small" role="alert">{err}</span>}<span className="grow" /><button className="btn sm ghost" onClick={onClose}>Cancel</button><button className="btn sm red" onClick={save}>Save recipe</button></>}>
      <div className="grid3"><label>Name<input value={f.t} maxLength={80} onChange={e => set({ t: e.target.value })} /></label><label>Servings<input type="number" min="1" value={f.y} onChange={e => set({ y: e.target.value })} /></label><label>Minutes<input type="number" min="0" value={f.min} onChange={e => set({ min: e.target.value })} /></label></div>
      <div><span className="lbl">Good for</span><div className="chips">{Object.entries(SLOTS).map(([k, l]) => <button key={k} type="button" className={`chip-btn${f.for.includes(k) ? ' on' : ''}`} aria-pressed={f.for.includes(k)} onClick={() => set({ for: f.for.includes(k) ? f.for.filter(s => s !== k) : [...f.for, k] })}>{l}</button>)}</div></div>
      <div className="recipe-body">
        <div className="stack">
          <h3>Ingredients</h3>
          {f.ing.map(([id, g], i) => kit.byId[id] && <Ing key={`${i}${id}`} food={kit.byId[id]} g={g} onChange={x => amend(i, x)} onRemove={() => set({ ing: f.ing.filter((_, j) => j !== i) })} />)}
          <input type="search" aria-label="Add an ingredient" placeholder="Add an ingredient" value={text} onChange={e => setText(e.target.value)} />
          {text && <div className="search-results">{searchFoods(text, kit.foods, 10).map(x => <button key={x.id} type="button" onClick={() => add(x)}><span>{x.n}</span><Icon name="plus" size={15} /></button>)}</div>}
          {made && <p className="small"><b>Per serving:</b> {facts(made.v)} <Level level={mealLevel(made.v[3], refKg(n))} /></p>}
        </div>
        <label>Directions, one step a line<textarea rows={9} value={f.do} onChange={e => set({ do: e.target.value })} /></label>
      </div>
    </Modal>
  );
}
function Ing({ food, g, onChange, onRemove }) {
  const units = unitsOf(food), [u, setU] = useState(() => measure(food, g).u);
  return (
    <div className="ate-row"><div className="row between"><b>{food.n}</b><button type="button" className="icon-btn" aria-label={`Remove ${food.n}`} onClick={onRemove}><Icon name="close" size={15} /></button></div>
      <div className="row gap amount"><input type="number" min="0" step="any" inputMode="decimal" aria-label={`Amount of ${food.n}`} key={u} defaultValue={+(g / units[u]).toFixed(2)} onChange={e => +e.target.value > 0 && onChange(+e.target.value * units[u])} />
        <select aria-label={`Unit for ${food.n}`} value={u} onChange={e => setU(e.target.value)}>{Object.keys(units).map(k => <option key={k}>{k}</option>)}</select></div></div>
  );
}

// The shopping list: everything the picked recipes need, by aisle.
export function Groceries({ ctx }) {
  const { n, kit, tweak } = ctx, cart = n.cart || [], got = n.got || [], extra = n.extra || [];
  const [msg, setMsg] = useState('');
  const aisles = groceries(cart, kit);
  const rows = [...aisles.map(([name, xs]) => [name, xs.map(x => ({ id: x.food.id, name: x.food.n, text: x.text }))]), ...(extra.length ? [['Also buy', extra.map(e => ({ id: `+${e}`, name: e }))]] : [])];
  const tick = id => tweak({ got: got.includes(id) ? got.filter(x => x !== id) : [...got, id] });
  function add(e) {
    e.preventDefault();
    const s = new FormData(e.target).get('item').trim();
    if (s && !extra.includes(s)) tweak({ extra: [...extra, s] });
    e.target.reset();
  }
  const left = rows.map(([name, xs]) => [name, xs.filter(x => !got.includes(x.id))]).filter(([, xs]) => xs.length);
  const copy = () => navigator.clipboard?.writeText(left.map(([name, xs]) => `${name}\n${xs.map(x => `- ${x.name}${x.text ? ` (${x.text})` : ''}`).join('\n')}`).join('\n\n')).then(() => setMsg('Copied. Paste it into Notes or a message.')).catch(() => setMsg("Couldn't copy on this device."));
  return (
    <div className="grocery">
      <div className="panel">
        <div className="panel-head"><h2>Recipes on the list</h2></div>
        {cart.map(c => { const r = kit.recipes.find(k => k.id === c.r); return r && (
          <div key={c.r} className="cart-row"><button className="plain grow" onClick={() => ctx.openRecipe(r)}>{r.t}</button>
            <button className="btn sm" aria-label={`Fewer servings of ${r.t}`} onClick={() => tweak({ cart: c.x > 1 ? cart.map(y => (y === c ? { ...c, x: c.x - 1 } : y)) : cart.filter(y => y !== c) })}><Icon name="minus" size={14} /></button>
            <span>{c.x} serving{c.x > 1 ? 's' : ''}</span>
            <button className="btn sm" aria-label={`More servings of ${r.t}`} onClick={() => tweak({ cart: cart.map(y => (y === c ? { ...c, x: c.x + 1 } : y)) })}><Icon name="plus" size={14} /></button></div>); })}
        {!cart.length && <p className="muted">Open a recipe and press Add to groceries. <button className="link" onClick={() => ctx.go('recipes')}>Browse recipes</button></p>}
        <form className="row gap" onSubmit={add} style={{ marginTop: 12 }}><input name="item" aria-label="Add something else" placeholder="Add something else" maxLength={60} className="grow" style={{ width: 'auto' }} /><button className="btn">Add</button></form>
      </div>
      <div className="panel">
        <div className="panel-head"><h2>Shopping list</h2><span className="row gap">{msg && <span className="ok small" role="status">{msg}</span>}
          {rows.length > 0 && <><button className="btn sm" onClick={copy}>Copy as text</button><button className="btn sm ghost" onClick={async () => await ask('Clear the whole list?', 'Clear') && tweak({ cart: [], got: [], extra: [] })}>Clear</button></>}</span></div>
        {rows.map(([name, xs]) => (
          <div key={name} className="aisle"><h3 className="menu-h">{name}</h3>
            {xs.map(x => <label key={x.id} className={`buy${got.includes(x.id) ? ' got' : ''}`}><input type="checkbox" checked={got.includes(x.id)} onChange={() => tick(x.id)} /><span className="grow">{x.name}</span><span className="muted">{x.text}</span></label>)}</div>
        ))}
        {!rows.length && <p className="empty">Your list is empty.</p>}
      </div>
    </div>
  );
}
