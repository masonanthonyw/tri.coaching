import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDay, fuelFor, sessionsOn, racePlan, countdown, sweatResult, carbResult, carbsPerHour, canLose, setup, insights, hm, clock } from './fuel.js';

const D = '2026-12-22'; // a Tuesday
const athlete = over => ({ ftp: 260, run_threshold_pace: 360, swim_css: 95, nutrition: { sex: 'm', born: 1998, height_cm: 178, weight_kg: 68, ...over } });
const workout = over => ({ id: 'w1', date: D, sport: 'run', title: 'Easy run', planned_duration_min: 45, ...over });
const food = (m, v) => ({ m, n: 'Food', q: 1, u: 'serving', g: 100, v });
const kcalOf = t => 4 * t.p + 9 * t.f + 4 * t.c;

test('rest days are low carb and hard days are high carb, with steady protein', () => {
  const rest = planDay(D, athlete(), {});
  const hard = planDay(D, athlete(), { workouts: [workout({ sport: 'bike', planned_duration_min: 120, planned_tss: 150 })] });
  assert.equal(rest.level, 1);
  assert.equal(hard.level, 3);
  assert.ok(hard.total.c > rest.total.c * 2);
  assert.ok(Math.abs(hard.total.p - rest.total.p) <= 10);
  assert.ok(Math.abs(rest.total.k - kcalOf(rest.total)) <= 5);
  assert.ok(Math.abs(hard.total.k - hard.energy.rest - hard.energy.life - hard.energy.work) < 100, 'eats what it burns');
});

test('the day color follows the training, not the job', () => {
  const on = (over, w) => planDay(D, athlete(over), { workouts: w ? [workout(w)] : [] }).level;
  for (const activity of ['desk', 'physical']) assert.deepEqual([on({ activity }), on({ activity }, { planned_duration_min: 60 }), on({ activity }, { planned_duration_min: 110 })], [1, 2, 3]);
});

test('meals and in-session fuel add up to the day', () => {
  const p = planDay(D, athlete(), { workouts: [workout({ planned_duration_min: 120 })] });
  assert.equal(p.meals.reduce((t, m) => t + m.c, 0) + p.during, p.total.c);
  assert.equal(p.meals.reduce((t, m) => t + m.p, 0), p.total.p);
});

test('fueling cutoffs are exact: 59 minutes is not 60', () => {
  const at = (min, over) => fuelFor(sessionsOn(D, { workouts: [workout({ planned_duration_min: min, ...over })] }, athlete())[0], athlete());
  assert.equal(at(59).before.level, 0);
  assert.equal(at(60).before.level, 1);
  assert.equal(at(60, { session_rpe: 8 }).before.level, 2);
  assert.equal(at(120).before.level, 3);
  assert.equal(at(59, { session_rpe: 8 }).during.high, 0);
  assert.equal(at(60, { session_rpe: 8 }).during.high, 50);
});

test('carbs per hour respect what the gut has been tested at', () => {
  const n = setup(athlete());
  assert.deepEqual(carbsPerHour('bike', 200, true, n), [60, 75]); // untested, some experience
  const tests = [{ kind: 'carb', sport: 'bike', rate: 100, comfort: 5 }, { kind: 'carb', sport: 'bike', rate: 120, comfort: 1 }];
  assert.equal(carbsPerHour('bike', 200, true, n, tests)[1], 100);
  assert.equal(carbsPerHour('run', 200, true, n, tests)[1], 65); // a bike test says nothing about the run
});

test('a 6 am session gets an early snack; an 8 am one gets breakfast first', () => {
  const plan = start => planDay(D, athlete(), { workouts: [workout({ planned_duration_min: 90, planned_start: start })] });
  const early = plan('06:00'), late = plan('08:00');
  assert.ok(early.meals.some(m => m.key === 'pre' && m.t < hm('06:00')));
  assert.ok(early.meals.find(m => m.key === 'breakfast').t > hm('07:30'));
  assert.ok(!late.meals.some(m => m.key === 'pre'));
  assert.ok(late.meals.find(m => m.key === 'breakfast').t < hm('08:00'));
});

test('a completed activity replaces its plan', () => {
  const w = workout({ activity_id: 'a1' }), a = { id: 'a1', date: D, sport: 'run', title: 'Run', duration_s: 7200, distance_m: 24000, intensity: 0.8 };
  const [s, ...more] = sessionsOn(D, { workouts: [w], activities: [a] }, athlete());
  assert.equal(more.length, 0);
  assert.equal(s.done, true);
  assert.equal(Math.round(s.kcal), 1632); // 68 kg x 24 km
});

test('skipping a meal moves its food to the meals left, unless smart adjustments are off', () => {
  const log = { skipped: ['breakfast'], items: [] };
  const on = planDay(D, athlete(), { log }), off = planDay(D, athlete({ smart: false }), { log });
  const lunch = p => p.meals.find(m => m.key === 'lunch');
  assert.ok(lunch(on).c > lunch(on).plan.c);
  assert.equal(lunch(off).c, lunch(off).plan.c);
  assert.equal(on.total.c, off.total.c);
  const over = planDay(D, athlete(), { log: { items: [food('breakfast', [3000, 100, 150, 300, 5, 0])] } });
  assert.ok(lunch(over).c > 0 && lunch(over).p > 0, 'never tells anyone to stop eating');
});

test('weight loss trims calories but is blocked for juniors and low targets', () => {
  const lose = planDay(D, athlete({ goal: 'lose' }), {}), keep = planDay(D, athlete(), {});
  assert.ok(lose.total.k < keep.total.k);
  assert.ok(lose.total.k > 1700);
  assert.equal(canLose({ born: 2010, height_cm: 178, weight_kg: 68 }, D), false);
  assert.equal(canLose({ born: 1998, height_cm: 178, weight_kg: 68, goal_weight_kg: 55 }, D), false);
  assert.equal(planDay(D, athlete({ goal: 'lose', born: 2010 }), {}).goal, 'maintain');
});

test('a long race brings a two day carb load and its own race morning', () => {
  const race = { id: 'r', name: '70.3', type: 'half', date: '2026-12-24', start: '07:00' };
  for (const d of ['2026-12-22', '2026-12-23']) assert.equal(planDay(d, athlete(), { races: [race] }).title, 'Carb load day');
  const day = planDay(race.date, athlete(), { races: [race], workouts: [workout({ date: race.date })] });
  assert.equal(day.sessions.length, 1);
  assert.equal(clock(day.meals[0].t), '3:45 am');
  const plan = racePlan(race, athlete());
  assert.equal(plan.during.find(d => d.sport === 'swim').total, 0);
  assert.ok(plan.during.find(d => d.sport === 'bike').total > 150);
  assert.ok(countdown(race).length > countdown({ ...race, type: 'k5' }).length);
});

test('sweat and carb tests', () => {
  const r = sweatResult({ pre_kg: 70, post_kg: 69.2, drank_ml: 500, minutes: 60, sodium_mg_l: 1000 });
  assert.equal(r.rate, 1.3);
  assert.equal(r.pct, 1.1);
  assert.deepEqual(r.drink, [800, 1050]);
  assert.equal(r.sodium, 1300);
  assert.deepEqual(carbResult({ grams: 120, minutes: 120, comfort: 5 }), { rate: 60, next: 70 });
  assert.equal(carbResult({ grams: 120, minutes: 120, comfort: 2 }).next, 50);
});

test('insights wait for enough data, then flag low protein', () => {
  const row = (date, v) => { const log = { items: v ? [food('lunch', v)] : [] }; return { date, log, plan: planDay(date, athlete(), { log }) }; };
  assert.match(insights([row(D)])[0][1], /three full days/);
  const rows = ['2026-12-20', '2026-12-21', D].map(d => row(d, [2200, 60, 80, 300, 30, 0]));
  assert.ok(insights(rows).some(([, text]) => /Protein averaged 60 g/.test(text)));
});
