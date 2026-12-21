// Foods and recipes: search, reading a typed meal, matching recipes and plates to a target, groceries, packaged foods.
// foods.json: { id, n name, a aisle, v per 100 g [kcal, protein, fat, carbs, fiber, sodium mg], u { unit: grams }, x flags, s search words }.
import foods from './foods.json' with { type: 'json' };
import recipes from './recipes.json' with { type: 'json' };
import { addUp, round } from './fuel.js';

export const AISLES = { P: 'Produce', M: 'Meat and fish', D: 'Dairy and eggs', B: 'Beans and soy', G: 'Grains and bread', N: 'Nuts and seeds', O: 'Oils, sauces and cans', S: 'Baking and sweet', K: 'Snacks', R: 'Ready meals', W: 'Drinks', F: 'Sports nutrition' };
// Flag letters: m meat, k pork, b beef, f fish, s shellfish, d dairy, e egg, g gluten, n tree nuts, p peanut, y soy, z sesame, h honey, r raw ingredient.
export const DIETS = { any: ['Everything', ''], pescatarian: ['Pescatarian', 'mkb'], vegetarian: ['Vegetarian', 'mkbfs'], vegan: ['Vegan', 'mkbfsdeh'] };
export const AVOID = { g: 'Gluten', d: 'Dairy', e: 'Egg', n: 'Tree nuts', p: 'Peanut', y: 'Soy', z: 'Sesame', f: 'Fish', s: 'Shellfish', k: 'Pork', b: 'Beef' };
export const allowed = (flags, n) => ![...(DIETS[n.diet]?.[1] || ''), ...(n.avoid || [])].some(x => flags.includes(x));

export const tidy = v => v.map((x, i) => (i === 0 || i === 5 ? Math.round(x) : Math.round(x * 10) / 10));
export const macros = (food, g) => tidy(food.v.map(x => (x * g) / 100));

// Everything the athlete can cook with or log: built in, plus their own foods, recipes and saved meals.
export function kitchen(rows = []) {
  const own = kind => rows.filter(r => r.kind === kind).map(r => ({ ...r.data, id: r.id, mine: true }));
  const all = [...own('food'), ...foods], byId = Object.fromEntries(all.map(f => [f.id, f]));
  const finish = r => ({ ...r, v: tidy(addUp(r.ing.map(([id, g]) => (byId[id]?.v || []).map(x => (x * g) / 100))).map(x => x / r.y)),
    x: [...new Set(r.ing.flatMap(([id]) => [...(byId[id]?.x || '')]))].join('').replace('r', '') });
  return { foods: all, byId, recipes: [...own('recipe'), ...recipes].map(finish), meals: own('meal') };
}

// --- Amounts ---
export const unitsOf = f => ({ ...f.u, ...(!f.u.oz && { oz: 28.35 }), g: 1 });
const SAME = /^(g|oz|lb|tbsp|tsp|large|medium|small|half|\d.*)$/;
const many = w => (/(ch|sh|s|x)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);
export const plural = (u, q) => (q <= 1 || SAME.test(u) ? u : u.replace(/^(cup|scoop)\b|[a-z]+$/i, many)); // "2 cups shredded", "2 hot dogs"
// One normal helping: 4 oz of meat or fish, otherwise one of the food's first unit.
export const helping = f => { const u = Object.keys(f.u)[0]; return { u, q: u === 'oz' && f.a === 'M' ? 4 : 1 }; };
const PART = [[0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']];
export function nice(q) { // 1.52 -> "1½"
  const whole = Math.floor(q + 0.1), rest = q - whole;
  if (q >= 10 || rest < 0.13) return String(Math.round(q) || +q.toFixed(2));
  return `${whole || ''}${PART.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a))[1]}`;
}
const POURED = /^(cup|cup shredded|tbsp|tsp|oz|lb|glass)$/; // everything else is counted: slices, eggs, bars
const count = q => (q >= 3 ? Math.round(q) : Math.max(0.5, Math.round(q * 2) / 2));
const snap = q => (q >= 10 ? Math.round(q) : [...PART.map(p => p[0]), 0, 1].map(p => Math.floor(q) + p).reduce((a, b) => (Math.abs(b - q) < Math.abs(a - q) ? b : a)));
// The most natural kitchen measure for some grams: 118 g of banana is "1 medium".
export function measure(food, g) {
  const options = Object.entries(food.u).map(([u, size], i) => {
    const q = POURED.test(u) ? snap(g / size) : count(g / size);
    return { u, q, off: q ? Math.abs(q * size - g) / g + i * 0.03 + (q > 8 ? 0.3 : 0) + (q < 0.3 ? 0.1 : 0) : 9 };
  });
  const best = options.reduce((a, b) => (b.off < a.off ? b : a));
  return best.off > 0.6 ? { u: 'g', q: Math.max(1, Math.round(g)) } : best;
}
export const amount = (food, g) => { const { u, q } = measure(food, g); return u === 'g' && q < 1 ? 'a pinch' : `${nice(q)} ${plural(u, q)}`; };

// "2 large eggs", "1½ bagels", "¾ cup white rice, cooked": a food and its amount as one phrase.
const PROPER = /^(Greek|French|English|Brussels|Medjool|Italian|Swiss|Cheerios|Snickers|Clif)/;
export function say(q, u, name) {
  const [head, ...rest] = name.split(', '), low = PROPER.test(head) ? head : head[0].toLowerCase() + head.slice(1), tail = rest.length ? `, ${rest.join(', ')}` : '';
  const list = low.split(' '), last = list.at(-1), end = list.slice(-u.split(' ').length);
  if (/^(large|medium|small)$/.test(u)) {
    const noun = q <= 1 || /s$/.test(last) ? last : /(potato|tomato)$/.test(last) ? `${last}es` : plural(last, 2);
    return `${nice(q)} ${u} ${[...list.slice(0, -1), noun].join(' ')}${tail}`;
  }
  if (words(end.join(' ')).join() === words(u).join()) return `${nice(q)} ${[...list.slice(0, -end.length), plural(u, q)].join(' ')}${tail}`; // "3 scrambled eggs", not "3 eggs scrambled eggs"
  return `${qty(q, u)} ${low}${tail}`;
}
export const qty = (q, u) => (/^\d/.test(u) ? `${nice(q)} × ${u}` : `${nice(q)} ${plural(u, q)}`);
// A logged row in words. Names people or labels wrote are left exactly as they are.
const BUILTIN = new Set(foods.map(f => f.id));
export const rowText = x => (/^(plan|quick)$/.test(x.i) ? x.n : BUILTIN.has(x.i) ? say(x.q, x.u, x.n) : `${qty(x.q, x.u)} ${x.n}`);

// A row in the food log. Only what the plan needs is stored: the whole app shares one online document.
export function logItem(food, meal, q, u) {
  const g = q * (unitsOf(food)[u] || 1);
  return { i: food.id, m: meal, n: food.n, q: +(+q).toFixed(2), u, g: Math.round(g * 10) / 10, v: macros(food, g) };
}
// A recipe portion as a log row.
export function logRecipe(r, meal, x = 1) {
  const g = r.ing.reduce((t, [, w]) => t + w, 0) / r.y;
  return { i: `recipe:${r.id}`, m: meal, n: r.t, q: x, u: 'serving', g: Math.round(g * x * 10) / 10, v: tidy(r.v.map(y => y * x)) };
}
// Macros typed in by hand, or a meal eaten to plan.
export const logPlain = (id, name, meal, v) => ({ i: id, m: meal, n: name, q: 1, u: 'serving', g: 100, v });
// The food behind a logged row, so its amount can still be changed even if it came from a barcode or a deleted food.
export const foodOf = (item, byId) => byId[item.i] || { id: item.i, n: item.n, v: item.v.map(x => (x / (item.g || 1)) * 100), u: { [item.u]: item.g / (item.q || 1) || 1 } };

// --- Search ---
const words = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '').split(/[^a-z0-9%]+/).filter(w => w && !/^(and|with|of|the)$/.test(w))
  .map(w => (w.length > 3 ? w.replace(/ies?$/, 'y').replace(/oes$/, 'o').replace(/(ch|sh|ss)es$/, '$1').replace(/([^s])s$/, '$1') : w));
const index = new WeakMap(); // foods never change, so their words are worked out once
const wordsOf = f => { if (!index.has(f)) index.set(f, [words(f.n), words(f.s || ''), words(f.n.split(',')[0])]); return index.get(f); };
export function searchFoods(query, list, limit = 30) {
  const ask = words(query);
  if (!ask.length) return [];
  return list.map(f => {
    const [name, also, head] = wordsOf(f);
    let score = f.mine ? 1.5 : 0;
    for (const w of ask) {
      const hit = head.includes(w) || also.includes(w) ? 3 : name.includes(w) ? 2.4 : name.some(x => x.startsWith(w)) ? 2 : also.some(x => x.startsWith(w)) ? 1.6 : 0;
      if (!hit) return null;
      score += hit;
    }
    if (head.join() === ask.join()) score += 2;
    return { f, score: score - head.length * 0.12 - (f.x?.includes('r') ? 2 : 0) };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, limit).map(r => r.f);
}

// Recipes by title, author or ingredient.
export function searchRecipes(query, kit) {
  const ask = words(query);
  return kit.recipes.filter(r => {
    const have = words([r.t, r.by || '', ...r.ing.map(([id]) => kit.byId[id]?.n || '')].join(' '));
    return ask.every(w => have.some(x => x.startsWith(w)));
  });
}

// --- Typed meals: "2 eggs, toast with peanut butter and a cup of coffee" ---
const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, couple: 2, few: 3, some: 1, dozen: 12, '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const UNIT = { tablespoon: 'tbsp', tbs: 'tbsp', tbsp: 'tbsp', teaspoon: 'tsp', tsp: 'tsp', ounce: 'oz', oz: 'oz', gram: 'g', g: 'g', gm: 'g', lb: 'lb', pound: 'lb', ml: 'ml', cup: 'cup', bowl: 'bowl', glass: 'glass', serving: 'serving', piece: 'serving', portion: 'serving' };
const PHRASES = [[/\bmac(aroni)?\s*(and|&|n)\s*cheese\b/g, 'macaroni cheese'], [/\bhalf\s*(and|&)\s*half\b/g, 'halfandhalf']];
// Dishes people name in one breath, spelled out. A number in front multiplies every part.
const MADE = Object.entries({
  '(?:peanut butter|pb)\\s*(?:and|&|n)\\s*(?:jelly|jam|j)(?: sandwich)?|pbj': '2 slices white bread, 2 tbsp peanut butter, 1 tbsp jam',
  'grilled cheese(?: sandwich)?': '2 slices white bread, 2 slices cheddar, 1 tbsp butter', 'avocado toast': '1 slice white bread, 50 g avocado', '(?:peanut butter|pb) toast': '1 slice white bread, 1 tbsp peanut butter',
  'turkey sandwich': '2 slices white bread, 3 slices deli turkey, 1 tbsp mayonnaise', 'ham sandwich': '2 slices white bread, 3 slices ham, 1 tbsp mayonnaise', 'tuna sandwich': '2 slices white bread, 1 can tuna, 1 tbsp mayonnaise',
  'coffee with milk': '1 cup coffee, 2 tbsp whole milk', 'coffee with cream': '1 cup coffee, 1 tbsp halfandhalf',
}).map(([name, parts]) => [new RegExp(`\\b(?:(\\d+|two|three) )?(?:${name})(?:e?s)?\\b`, 'g'), parts.split(', ')]);
// What people most often mean by a word that fits several foods.
const USUAL = { bean: 'black_beans', cheese: 'cheddar', chip: 'potato_chips', berry: 'blueberries', chocolate: 'dark_choc', turkey: 'turkey_deli', tuna: 'tuna', protein: 'whey', nugget: 'chicken_tenders', 'chicken nugget': 'chicken_tenders' };
export function parseMeal(text, list) {
  const find = s => { const id = USUAL[words(s).join(' ')]; return (id && list.find(f => f.id === id)) || searchFoods(s, list, 1)[0]; };
  let t = ` ${text.toLowerCase()} `;
  for (const [from, to] of PHRASES) t = t.replace(from, to);
  for (const [from, parts] of MADE) t = t.replace(from, (_, n) => parts.map(p => `${n || ''} ${p}`).join(', '));
  return t.split(/\s*(?:[,;\n+&]|\band\b|\bwith\b|\bplus\b|\bon\b)\s*/).map(s => s.trim()).filter(Boolean).map(chunk => {
    let rest = chunk.replace(/^(about|around|roughly|i had|i ate|had|ate)\s+/, '').replace(/(\d)([a-z½¼¾⅓⅔])/g, '$1 $2').split(/\s+/), q = null;
    const num = w => { if (/^\d+\/\d+$/.test(w)) { const [a, b] = w.split('/'); return a / b; } return /^\d*\.?\d+$/.test(w) ? +w : COUNT[w]; };
    while (rest.length > 1 && num(rest[0]) != null) { const x = num(rest.shift()); q = q == null ? x : x < 1 ? (q === 1 && /^(a|an)$/.test(chunk.split(' ')[0]) ? x : q + x) : q * x; }
    let u = UNIT[words(rest[0] || '')[0]];
    if (u && rest.length > 1) rest.shift(); else u = null;
    rest = rest.filter(w => w !== 'of');
    let found = find(rest.join(' ')), size = found && !u && q != null && Object.keys(found.u).find(x => rest.some(w => words(w)[0] === words(x)[0]));
    if (!u) { // "2 slices of bread", "a large banana": the measure belongs to the food
      for (let k = 0; k < rest.length && !size; k++) {
        const others = rest.filter((_, j) => j !== k).join(' '), f = others && find(others);
        const key = f && Object.keys(f.u).find(x => words(x)[0] === words(rest[k])[0]);
        if (key) { size = key; found = f; }
      }
    }
    // "chicken burrito" when only a bean one is listed: fall back to the main word and say it's a guess.
    const guess = !found && rest.length > 1;
    if (guess) found = find(rest.at(-1)) || find(rest.slice(0, -1).join(' '));
    if (!found) return { text: chunk };
    const { u: base, q: usual } = helping(found), units = unitsOf(found);
    if (guess) return { text: chunk, food: found, q: q ?? (units[u] ? 1 : usual), u: units[u] ? u : base, guess };
    if (found.u.cup && (u === 'bowl' || u === 'glass')) return { text: chunk, food: found, q: (q ?? 1) * (u === 'bowl' ? 1.5 : 1), u: 'cup' };
    if (size) return { text: chunk, food: found, q: q ?? 1, u: size };
    if (!u || u === 'serving') return { text: chunk, food: found, q: u ? (q ?? 1) * usual : q ?? usual, u: base };
    if (units[u]) return { text: chunk, food: found, q: q ?? 1, u };
    const cup = found.u.cup || (found.u.tbsp ? found.u.tbsp * 16 : 0);
    const grams = { tbsp: cup / 16, tsp: (found.u.tbsp || cup / 16) / 3, lb: 453.6, ml: 1, bowl: cup * 1.5, glass: cup, cup }[u];
    return grams ? { text: chunk, food: found, q: Math.round((q ?? 1) * grams), u: 'g' } : { text: chunk, food: found, q: q ?? 1, u: base };
  });
}

// --- What to eat ---
export const SLOTS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks', early: 'Before training', during: 'During', recovery: 'Recovery', load: 'Carb load' };
export const slotOf = (meal, plan) => (plan?.load && !meal.snack ? ['load'] : meal.key.startsWith('race') ? (meal.c > 50 ? ['load', 'early'] : ['during']) : meal.key.startsWith('pre') ? ['early']
  : meal.key.startsWith('post') ? ['recovery'] : meal.key.startsWith('snack') ? (meal.pre ? ['early', 'snack'] : meal.post ? ['recovery', 'snack'] : ['snack']) : [meal.key]);
const hash = s => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

// Recipes that fit a meal's targets, each with the number of servings that comes closest. seed (the date) keeps days varied.
export function matchRecipes(meal, n, kit, plan, seed = '', limit = 8) {
  const slots = slotOf(meal, plan), low = slots.includes('early'), taper = plan?.load || plan?.race;
  const odd = (r, x) => (plan?.load && !meal.snack && !r.for.includes(meal.key) ? 0.5 : 0) + (taper && r.v[4] * x > 6 ? 0.4 : 0) + (x > 2 ? 0.25 : 0); // pasta at breakfast, fiber before a race, three muffins
  return kit.recipes.filter(r => allowed(r.x, n) && r.for.some(s => slots.includes(s)) && !(low && r.v[2] > 12)).map(r => {
    const miss = x => (Math.abs(r.v[3] * x - meal.c) / Math.max(meal.c, 25)) * 1.2 + (Math.abs(r.v[1] * x - meal.p) / Math.max(meal.p, 15)) * 0.7 + (Math.abs(r.v[0] * x - meal.k) / Math.max(meal.k, 200)) * 0.6;
    const x = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5].reduce((a, b) => (miss(b) < miss(a) ? b : a));
    return { r, x, v: tidy(r.v.map(y => y * x)), miss: miss(x) + odd(r, x) + (hash(r.id + seed + meal.key) % 100) / 400 - (n.favs.includes(r.id) ? 0.15 : 0) };
  }).sort((a, b) => a.miss - b.miss).slice(0, limit);
}

// Simple plates: a protein, a carb, a vegetable or fruit, and a fat, in amounts worked out to land on the meal's targets.
const PLATES = { // protein, carb, produce (fixed portion), fat
  breakfast: ['egg sourdough strawberries avocado', 'greek granola blueberries almonds', 'whey oatmeal banana peanut_butter', 'cottage bagel peach almond_butter', 'egg_white tortilla pepper avocado', 'tofu potato spinach olive_oil', 'plant_protein oatmeal blueberries almond_butter'],
  lunch: ['chicken rice broccoli olive_oil', 'turkey_deli bread_ww tomato avocado', 'tuna rice cucumber mayo', 'black_beans rice salsa avocado', 'tofu rice_noodles pepper peanut_butter', 'salmon quinoa greens olive_oil', 'chicken tortilla lettuce avocado', 'lentils couscous cucumber feta', 'turkey_deli bread_gf tomato avocado'],
  dinner: ['salmon potato asparagus olive_oil', 'beef_ground pasta marinara parmesan', 'chicken sweet_potato green_beans butter', 'shrimp rice snap_peas sesame_oil', 'steak potato_baked greens butter', 'tempeh rice_brown broccoli sesame_oil', 'cod rice zucchini olive_oil', 'pork rice cabbage olive_oil', 'black_beans tortilla_corn pepper avocado', 'turkey_ground pasta_gf marinara olive_oil'],
  snack: ['greek granola raspberries walnuts', 'cottage crackers pineapple almonds', 'turkey_deli crackers grapes cheddar', 'egg_boiled rice_cakes apple almonds', 'whey milk banana peanut_butter', 'edamame rice_cakes mandarin cashews', 'plant_protein oat_milk banana almond_butter'],
  early: ['- bagel honey -', '- sourdough jam -', '- rice_cakes banana -', '- applesauce pretzels -', '- oats_quick banana -', '- english_muffin maple_syrup -', '- fig_bar applesauce -'],
  recovery: ['whey choc_milk banana -', 'greek granola blueberries -', 'turkey_deli bagel apple -', 'whey rice_cereal strawberries milk', 'plant_protein oat_milk banana -', 'chicken pita grapes hummus', 'tuna rice pineapple -'],
  load: ['chicken rice pineapple olive_oil', 'turkey_deli bagel grapes jam', 'chicken pasta marinara parmesan', 'egg pancake banana maple_syrup', 'tofu rice mango honey', 'whey rice_cereal banana milk', 'shrimp rice_noodles mango honey'],
};
const PORTION = { banana: 118, honey: 21, jam: 20, maple_syrup: 20, pretzels: 25, applesauce: 90, avocado: 50, marinara: 180, salsa: 64, greens: 60, lettuce: 40, spinach: 45, apple: 182, peach: 150, tomato: 80, cucumber: 80, grapes: 75, pepper: 100, asparagus: 134, broccoli: 156, green_beans: 125, snap_peas: 90, zucchini: 150, cabbage: 90, pineapple: 83, mango: 83 };
const SWAP = { bread_gf: 'g', pasta_gf: 'g', plant_protein: 'd' }; // stand-ins, only for athletes who leave out the usual food
export function plates(meal, n, kit, plan, seed = '', limit = 5) {
  const slots = slotOf(meal, plan), key = slots.find(s => PLATES[s]) || 'early'; // nothing heavier in the last hour before a race
  const fits = f => !f || (allowed(f.x || '', n) && !(SWAP[f.id] && allowed(SWAP[f.id], n)));
  return PLATES[key].map(row => row.split(' ').map(id => kit.byId[id])).filter(p => p.every(fits)).map(([P, C, V, F]) => {
    const g = new Map([[V, (PORTION[V.id] || 75) * (meal.key.startsWith('snack') && !PORTION[V.id] ? 0.8 : 1)]]);
    // Take turns closing the gap on carbs, protein and fat; a few rounds settle because each food mostly moves one of them.
    for (let i = 0; i < 25; i++) for (const [f, k, goal, max] of [[C, 3, meal.c, 600], [P, 1, meal.p, 350], [F, 2, meal.f, 70]]) {
      if (!f) continue;
      const others = [...g].reduce((t, [o, x]) => t + (o === f ? 0 : (o.v[k] * x) / 100), 0);
      g.set(f, Math.min(max, Math.max(0, ((goal - others) / (f.v[k] || 1)) * 100)));
    }
    const items = [P, C, V, F].filter(f => f && (f === V || (g.get(f) * f.v[0] > 1200 && !(f === P && f.a === 'M' && g.get(f) < 40)))).map(f => { const { u, q } = measure(f, g.get(f)); return logItem(f, meal.key, q, u); });
    const v = tidy(addUp(items.map(x => x.v)));
    return { items, v, miss: Math.abs(v[3] - meal.c) / Math.max(meal.c, 25) + Math.abs(v[1] - meal.p) / Math.max(meal.p, 15) + (hash(C.id + V.id + seed + meal.key) % 100) / 150 + (items.some(x => x.q > 6 && !POURED.test(x.u)) ? 0.4 : 0) };
  }).sort((a, b) => a.miss - b.miss).slice(0, limit);
}

// --- Groceries ---
// cart: [{ r: recipe id, x: servings }]. Returns [[aisle, [{ food, g, text }]]].
export function groceries(cart, kit) {
  const need = {};
  for (const { r, x } of cart) for (const [id, g] of kit.recipes.find(k => k.id === r)?.ing || []) {
    const y = kit.recipes.find(k => k.id === r).y;
    need[id] = (need[id] || 0) + (g * x) / y;
  }
  const list = Object.entries(need).filter(([id]) => kit.byId[id]).map(([id, g]) => {
    const food = kit.byId[id];
    return { food, g, text: 'PM'.includes(food.a) && g >= 340 ? `${nice(g / 453.6)} lb` : amount(food, g) };
  });
  return Object.entries(AISLES).map(([a, name]) => [name, list.filter(x => (x.food.a || 'S') === a).sort((x, y) => x.food.n.localeCompare(y.food.n))]).filter(([, xs]) => xs.length);
}

// --- Packaged foods from Open Food Facts, a free public database ---
const FIELDS = 'fields=code,product_name,brands,nutriments,serving_size,serving_quantity';
export function packaged(p) {
  const x = p?.nutriments || {}, n = k => Math.max(0, +x[`${k}_100g`] || 0), P = n('proteins'), F = n('fat'), C = n('carbohydrates');
  if (!p?.product_name || P + F + C <= 0 || P + F + C > 105) return null; // no usable label
  const brand = (Array.isArray(p.brands) ? p.brands[0] : String(p.brands || '').split(',')[0] || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim();
  let name = p.product_name.trim();
  if (!/[a-z]/.test(name)) name = name[0] + name.slice(1).toLowerCase(); // some labels were typed in all capitals
  const serving = +p.serving_quantity;
  return {
    id: `off:${p.code}`, n: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand[0].toUpperCase()}${brand.slice(1)} ${name}` : name,
    v: tidy([n('energy-kcal') || 4 * P + 9 * F + 4 * C, P, F, C, n('fiber'), n('sodium') * 1000]), u: { ...(serving > 0 && { serving }), '100 g': 100 }, size: p.serving_size,
  };
}
export async function searchPackaged(query) {
  const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=24&${FIELDS}`);
  if (!res.ok) throw new Error('The packaged food search is busy. Try again in a minute.');
  return (await res.json()).hits.map(packaged).filter(Boolean);
}
export async function byBarcode(code) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?${FIELDS}`);
  if (!res.ok && res.status !== 404) throw new Error('The barcode lookup is busy. Try again in a minute.');
  return packaged((await res.json()).product);
}

// Fruit and vegetable servings in a day's log: about 80 g each, not counting potatoes, corn and other starches.
const STARCHY = /potato|corn|peas|plantain|squash/i;
export function produce(items, kit) {
  const veg = (id, g) => { const f = kit.byId[id]; return f?.a === 'P' && !STARCHY.test(f.n) ? g / 80 : 0; };
  return Math.round(items.reduce((t, x) => {
    const r = x.i.startsWith('recipe:') && kit.recipes.find(k => k.id === x.i.slice(7));
    return t + (r ? r.ing.reduce((s, [id, g]) => s + veg(id, (g * x.q) / r.y), 0) : veg(x.i, x.g));
  }, 0) * 2) / 2;
}
