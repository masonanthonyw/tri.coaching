import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kitchen, searchFoods, parseMeal, matchRecipes, plates, groceries, amount, nice, packaged, logItem, logRecipe, rowText, produce, searchRecipes, foodOf, allowed, SLOTS } from './food.js';
import { planDay, setup } from './fuel.js';

const kit = kitchen();
const athlete = { nutrition: { sex: 'm', born: 1998, height_cm: 178, weight_kg: 68 } };
const top = q => searchFoods(q, kit.foods)[0]?.id;

test('every food and recipe is usable', () => {
  assert.equal(new Set(kit.foods.map(f => f.id)).size, kit.foods.length);
  for (const f of kit.foods) assert.ok(f.v.length === 6 && f.v.every(Number.isFinite) && Object.values(f.u).every(g => g > 0), f.id);
  for (const r of kit.recipes) {
    assert.ok(r.ing.every(([id, g]) => kit.byId[id] && g > 0), r.id);
    assert.ok(r.for.every(s => SLOTS[s]) && (r.do || r.url), r.id);
    assert.ok(r.v[0] > 50 && r.v[0] < 900, `${r.id} ${r.v[0]} kcal`);
  }
});

test('search finds the food people mean', () => {
  for (const [q, id] of [['banana', 'banana'], ['eggs', 'egg'], ['chicken breast', 'chicken'], ['white rice', 'rice'], ['peanut butter', 'peanut_butter'], ['oj', 'orange_juice'], ['toast', 'bread'], ['greek yog', 'greek'], ['blueberries', 'blueberries'], ['gatorade', 'sports_drink'], ['milk', 'milk_whole']])
    assert.equal(top(q), id, q);
  assert.equal(searchFoods('zzz', kit.foods).length, 0);
});

test('typed meals turn into foods with amounts', () => {
  const read = t => parseMeal(t, kit.foods).map(x => (x.food ? `${+x.q.toFixed(2)} ${x.u} ${x.food.id}` : `? ${x.text}`));
  assert.deepEqual(read('2 eggs and toast with peanut butter'), ['2 large egg', '1 slice bread', '1 tbsp peanut_butter']);
  assert.deepEqual(read('1 1/2 cups of white rice, 5oz chicken'), ['1.5 cup rice', '5 oz chicken']);
  assert.deepEqual(read('a large banana'), ['1 large banana']);
  assert.deepEqual(read('two slices of sourdough'), ['2 slice sourdough']);
  assert.deepEqual(read('mac and cheese'), ['1 cup mac_cheese']);
  assert.deepEqual(read('half a cup of oats'), ['0.5 cup oats']);
  assert.deepEqual(read('1 cup unicorn'), ['? 1 cup unicorn']);
  assert.deepEqual(read('a glass of milk'), ['1 cup milk_whole']);
  assert.equal(read('pb&j').length, 3);
  assert.deepEqual(read('2 grilled cheese sandwiches'), ['4 slice bread', '4 slice cheddar', '2 tbsp butter']);
  assert.deepEqual(read('rice and beans'), ['1 cup rice', '1 cup black_beans']);
  assert.deepEqual(read('steak, a slice of cheese, 6 chicken nuggets'), ['4 oz steak', '1 slice cheddar', '6 nugget chicken_tenders']);
  assert.deepEqual(read('100g of chicken'), ['100 g chicken']);
});

test('amounts read like a recipe', () => {
  assert.equal(nice(1.5), '1½');
  assert.equal(nice(0.33), '⅓');
  assert.equal(nice(3), '3');
  assert.equal(amount(kit.byId.banana, 118), '1 medium');
  assert.equal(amount(kit.byId.rice, 240), '1½ cups');
  assert.equal(amount(kit.byId.egg, 100), '2 large');
  assert.equal(rowText(logItem(kit.byId.egg, 'lunch', 2, 'large')), '2 large eggs');
  assert.equal(rowText(logItem(kit.byId.bread, 'lunch', 2, 'slice')), '2 slices white bread');
  assert.equal(rowText(logItem(kit.byId.egg_scrambled, 'lunch', 3, 'egg')), '3 scrambled eggs');
  assert.equal(rowText(logItem(kit.byId.hot_dog, 'lunch', 2, 'hot dog')), '2 hot dogs, in a bun');
  assert.equal(rowText({ i: 'off:1', q: 1, u: 'serving', n: 'Clif Bar' }), '1 serving Clif Bar');
});

test('ideas for each meal land near its targets and respect the diet', () => {
  const plan = planDay('2026-12-22', athlete, { workouts: [{ id: 'w', date: '2026-12-22', sport: 'bike', title: 'Ride', planned_duration_min: 120 }] });
  for (const diet of ['any', 'vegan']) {
    const n = { ...setup(athlete), diet };
    for (const m of plan.meals) {
      const ps = plates(m, n, kit, plan), rs = matchRecipes(m, n, kit, plan);
      assert.ok(ps.length > 0 && rs.length > 0, `${diet} ${m.key}`);
      assert.ok(Math.abs(ps[0].v[3] - m.c) <= Math.max(12, m.c * 0.2), `${diet} ${m.key}: ${ps[0].v[3]} g for ${m.c} g`);
      assert.ok([...ps.flatMap(p => p.items.map(x => kit.byId[x.i].x || '')), ...rs.map(r => r.r.x)].every(x => allowed(x, n)));
    }
  }
});

test('groceries add up across recipes', () => {
  const list = groceries([{ r: 'race-rice-bowl', x: 2 }, { r: 'salted-banana', x: 1 }], kit);
  const produce = list.find(([a]) => a === 'Produce')[1];
  assert.equal(produce.find(x => x.food.id === 'banana').g, 354);
});

test('own foods, packaged foods and logged rows', () => {
  const mine = kitchen([{ id: 'x1', kind: 'food', data: { n: 'Mom chili', v: [100, 8, 3, 10, 3, 300], u: { bowl: 350 } } }]);
  assert.equal(searchFoods('mom chili', mine.foods)[0].id, 'x1');
  const bar = packaged({ code: '1', product_name: 'Crunchy Peanut Butter', brands: ['xx:clif'], serving_quantity: '68', nutriments: { proteins_100g: 16, fat_100g: 10, carbohydrates_100g: 60 } });
  assert.equal(bar.n, 'Clif Crunchy Peanut Butter');
  assert.equal(bar.v[0], 394);
  assert.equal(packaged({ code: '2', product_name: 'Water', nutriments: {} }), null);
  const row = logItem(bar, 'snack1', 2, 'serving');
  assert.equal(row.g, 136);
  assert.equal(Math.round(logItem(foodOf(row, {}), 'snack1', 1, 'serving').v[3]), 41); // still editable once the lookup is gone
});

test('recipes can be searched and logged, and count toward fruit and vegetables', () => {
  assert.ok(searchRecipes('salmon', kit).length >= 3);
  const r = kit.recipes.find(x => x.id === 'big-chicken-salad'), row = logRecipe(r, 'lunch', 2);
  assert.equal(row.v[1], Math.round(r.v[1] * 20) / 10);
  assert.ok(produce([row], kit) > 3);
  assert.equal(produce([logItem(kit.byId.potato, 'lunch', 2, 'cup')], kit), 0);
  assert.equal(Math.round(logItem(foodOf(row, kit.byId), 'lunch', 1, 'serving').v[1]), Math.round(r.v[1]));
});
