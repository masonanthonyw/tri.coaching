// Nutrition engine: turns the training calendar into daily energy, macros, colored meals and session fueling.
// Pure functions with no data files, so any screen can use them. The Learn page explains the same rules in plain words.
// Macro lists are [kcal, protein g, fat g, carbs g, fiber g, sodium mg], the same order as foods.json.
import { flatten, intensity, stepSeconds, stepMeters } from './structure.js';
import { MILE, YD100 } from './metrics.js';
import { addDays, parse } from './dates.js';

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const round = (x, to = 5) => Math.round(x / to) * to;
const sum = (xs, f) => xs.reduce((t, x) => t + (f(x) || 0), 0);
export const addUp = lists => lists.reduce((t, v) => t.map((x, i) => x + (v[i] || 0)), [0, 0, 0, 0, 0, 0]);
// Clock times are minutes after midnight.
export const hm = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
export const hhmm = t => `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(Math.round(t % 60)).padStart(2, '0')}`;
export const clock = t => { t = Math.round(t + 1440) % 1440; return `${Math.floor(t / 60) % 12 || 12}:${String(t % 60).padStart(2, '0')} ${t < 720 ? 'am' : 'pm'}`; };

export const MEALS = { // name, share of the day's food
  breakfast: ['Breakfast', 1], snack1: ['Morning snack', 0.6], lunch: ['Lunch', 1.05],
  snack2: ['Afternoon snack', 0.6], dinner: ['Dinner', 1.05], snack3: ['Evening snack', 0.5],
};
const BASE = {
  goal: 'performance', activity: 'light', experience: 'some', diet: 'any', avoid: [], fasted: true, smart: true, units: 'us', favs: [],
  meals: { breakfast: '07:30', snack1: '10:00', lunch: '12:30', snack2: '15:30', dinner: '18:30', snack3: '' },
  start: { wk: '06:00', we: '07:00' }, show: { home: true, targets: true, logged: true, workout: true },
};
export const setup = a => {
  const n = a?.nutrition || {};
  return { ...BASE, ...n, meals: { ...BASE.meals, ...n.meals }, start: { ...BASE.start, ...n.start }, show: { ...BASE.show, ...n.show } };
};
export const ready = a => Boolean(a?.nutrition?.weight_kg && a.nutrition.height_cm && a.nutrition.born);

// Traffic light for carbs, scaled to body weight. 1 low, 2 moderate, 3 high. It marks how much, never good or bad.
// A meal is judged by the carbs in it, a day by the carbs its training burns, so a rest day is low whatever your job is like.
export const LEVEL = ['', 'Low', 'Moderate', 'High'];
export const mealLevel = (carbs, kg) => (carbs <= 0.8 * kg ? 1 : carbs <= 1.35 * kg ? 2 : 3);
export const dayLevel = (burnt, kg) => (burnt <= 0.7 * kg ? 1 : burnt < 2.4 * kg ? 2 : 3);

// --- Energy ---
export const ACTIVITY = { desk: 1.3, light: 1.4, feet: 1.5, physical: 1.65 };
export const ageOn = (n, date) => +date.slice(0, 4) - n.born;
export const resting = (n, date) => // Mifflin-St Jeor, unless a tested number was entered
  +n.rmr || 10 * n.weight_kg + 6.25 * n.height_cm - 5 * ageOn(n, date) + ({ m: 5, f: -161 }[n.sex] ?? -78);
// Grams per kg use a capped weight, so a heavier athlete isn't told to eat far more protein than helps.
export const refKg = n => (n.weight_kg ? Math.min(n.weight_kg, n.height_cm ? 27 * (n.height_cm / 100) ** 2 : Infinity) : 70);
// shortcut: typical athlete body fat, add a body-fat box to Setup if someone needs an exact figure.
const leanKg = n => n.weight_kg * ({ m: 0.85, f: 0.77 }[n.sex] ?? 0.81);
// Weight loss stays off for under-18s and for anyone it would take below a BMI of 18.5.
export function canLose(n, date) {
  const floor = 18.5 * (n.height_cm / 100) ** 2;
  return ageOn(n, date) >= 18 && n.weight_kg > floor && !(n.goal_weight_kg < floor);
}

// --- Sessions ---
const PLAIN_IF = { bike: 0.68, run: 0.76, swim: 0.8, strength: 0.6, mobility: 0.5, other: 0.6 };
const PLAIN_MIN = { swim: 60, bike: 60, run: 60, brick: 75, strength: 45, mobility: 20 }; // no duration on the plan
const HARD_IF = { bike: 0.8, run: 0.84, swim: 0.9 };
const speedAt = (sport, i, a) => ({ run: (MILE / (a.run_threshold_pace || 480)) * i, swim: (YD100 / (a.swim_css || 105)) * i, bike: 8.3 }[sport]);

// Energy above rest for one leg. 1 kJ of work on the bike costs about 1 kcal; running costs about 1 kcal per kg per km.
function burned(L, a, n) {
  const kg = n.weight_kg || 70;
  if (L.sport === 'bike') return L.kj || ((a.ftp || kg * (n.sex === 'f' ? 2.3 : 2.7)) * L.if * 0.95 * L.s) / 1000;
  if (L.sport === 'run') return (kg * (L.m || L.s * speedAt('run', L.if, a))) / 1000;
  return (kg * L.s * ({ swim: 3 + 5.5 * L.if, strength: 4, mobility: 1.8 }[L.sport] ?? 4.5)) / 3600;
}
function plannedLegs(w, a) {
  const by = {};
  for (const st of flatten(w.steps || [], w.sport)) {
    const s = stepSeconds(st, a), i = intensity(st, a), L = (by[st.sport] ||= { sport: st.sport, s: 0, m: 0, load: 0, hard: 0 });
    L.s += s; L.m += stepMeters(st, a) || 0; L.load += s * i * i; if (i >= 0.88) L.hard += s;
  }
  const legs = Object.values(by).filter(L => L.s > 0).map(L => ({ ...L, if: Math.sqrt(L.load / L.s) }));
  if (legs.length) return legs;
  const main = w.sport === 'brick' ? 'bike' : w.sport;
  let i = w.session_rpe ? 0.45 + w.session_rpe * 0.055 : PLAIN_IF[main] ?? 0.6;
  let s = w.planned_duration_min * 60 || (w.planned_distance_m && speedAt(main, i, a) ? w.planned_distance_m / speedAt(main, i, a) : (PLAIN_MIN[w.sport] || 0) * 60);
  if (!s) return []; // e.g. an "other" entry used as a note
  if (+w.planned_tss) i = clamp(main === 'swim' ? Math.cbrt(w.planned_tss * 36 / s) : Math.sqrt(w.planned_tss * 36 / s), 0.4, 1.15);
  const guess = !w.planned_duration_min && !w.planned_distance_m;
  if (w.sport === 'brick') return [{ sport: 'bike', s: s * 0.75, if: i, guess }, { sport: 'run', s: s * 0.25, if: i, guess }];
  return [{ sport: main, s, m: +w.planned_distance_m || 0, if: i, guess }];
}
const doneLeg = x => ({
  sport: x.sport, s: x.duration_s || 0, m: x.distance_m || 0, if: x.intensity || (x.rpe ? 0.45 + x.rpe * 0.055 : PLAIN_IF[x.sport] ?? 0.6),
  kj: x.sport === 'bike' ? x.work_kj || (x.avg_power ? (x.avg_power * x.duration_s) / 1000 : 0) : 0,
});
const isHard = legs => legs.some(L => L.if >= (HARD_IF[L.sport] ?? 9) || L.hard >= 600);

function session(base, legs, a, n) {
  const seconds = sum(legs, L => L.s);
  return {
    ...base, legs, seconds, meters: sum(legs, L => L.m), guess: legs.some(L => L.guess), hard: base.hard || isHard(legs),
    if: seconds ? Math.sqrt(sum(legs, L => L.s * L.if * L.if) / seconds) : 0, kcal: sum(legs, L => burned(L, a, n)),
  };
}

// Everything being trained on one day, in time order. A finished activity replaces its plan; a race replaces the whole day.
export function sessionsOn(date, { workouts = [], activities = [], races = [] }, a) {
  const n = setup(a), race = races.find(r => r.date === date);
  if (race) return [raceSession(race, a, n)];
  const acts = Object.fromEntries(activities.map(x => [x.id, x])), linked = new Set(workouts.map(w => w.activity_id).filter(Boolean));
  const at = x => { if (!x?.start_time) return null; const d = new Date(x.start_time); return d.getHours() * 60 + d.getMinutes(); };
  const list = [
    ...workouts.filter(w => w.date === date).map(w => {
      const act = acts[w.activity_id], plan = plannedLegs(w, a);
      return session({ key: `w:${w.id}`, sport: w.sport, title: w.title, workout: w, activity: act, done: Boolean(act), hard: isHard(plan),
        at: at(act) ?? (w.planned_start ? hm(w.planned_start) : null) }, act ? [doneLeg(act)] : plan, a, n);
    }),
    ...activities.filter(x => x.date === date && !linked.has(x.id))
      .map(x => session({ key: `a:${x.id}`, sport: x.sport, title: x.title, activity: x, done: true, at: at(x) }, [doneLeg(x)], a, n)),
  ].filter(s => s.seconds > 0);
  // Sessions with no start time get the athlete's usual one, or the next free part of the day.
  const usual = hm([0, 6].includes(parse(date).getDay()) ? n.start.we : n.start.wk);
  const tries = [usual, usual < 720 ? 1050 : 390, 720, 1170], placed = [];
  for (const s of [...list].sort((x, y) => (x.at == null) - (y.at == null))) {
    const len = s.seconds / 60, free = t => placed.every(o => t >= o.end + 30 || t + len + 30 <= o.start);
    s.start = s.at ?? tries.find(free) ?? tries[3];
    s.end = s.start + len;
    placed.push(s);
  }
  return placed.sort((x, y) => x.start - y.start);
}

// --- Fueling one session ---
export const tested = (tests, sport) => // best carb intake per hour the gut handled well
  Math.max(0, ...tests.filter(t => t.kind === 'carb' && t.sport === (sport === 'brick' ? 'bike' : sport) && t.comfort >= 4).map(t => t.rate));
export function sweatRate(tests, sport, hot) { // average liters per hour; hot means 79°F and up
  const own = tests.filter(t => t.kind === 'sweat' && t.sport === (sport === 'brick' ? 'bike' : sport));
  const xs = hot == null ? own : own.filter(t => (t.temp_f >= 79) === hot);
  return xs.length ? sum(xs, t => t.rate) / xs.length : null;
}
const GPH = { // from this many minutes: grams of carbs per hour, low and high
  easy: [[90, 30, 50], [120, 45, 60], [150, 60, 80]], hard: [[60, 30, 50], [90, 50, 70], [120, 70, 90]],
};
export const UNTESTED = { new: 60, some: 75, experienced: 90 };
export function carbsPerHour(sport, minutes, hard, n, tests = []) {
  if (['strength', 'mobility'].includes(sport)) return [0, 0];
  if (sport === 'swim') return minutes >= 90 ? [30, 45] : [0, 0];
  let [, lo, hi] = GPH[hard ? 'hard' : 'easy'].findLast(r => minutes >= r[0]) || [0, 0, 0];
  if (!hi) return [0, 0];
  const best = tested(tests, sport), cap = best ? best + 10 : UNTESTED[n.experience] - (sport === 'run' ? 10 : 0);
  if (best > hi && minutes >= 150) hi = Math.min(best, 120);
  hi = Math.min(hi, cap);
  return [Math.min(lo, Math.max(30, hi - 15)), hi].map(x => round(x));
}

// How much to eat before: 0 nothing needed, then low, moderate, high.
function beforeLevel(s) {
  const m = s.seconds / 60;
  if (s.sport === 'swim') return (s.hard && m >= 60) || m > 90 ? 3 : m >= 60 || (s.hard && m >= 45) ? 2 : 1;
  if (['strength', 'mobility', 'other'].includes(s.sport)) return m >= 75 ? 1 : 0;
  if (m >= (s.sport === 'run' ? 120 : 150)) return 3;
  return m >= 60 ? (s.hard ? 2 : 1) : 0;
}
export function fuelFor(s, a, tests = []) {
  const n = setup(a), kg = refKg(n), m = s.seconds / 60, h = m / 60, before = beforeLevel(s);
  const [low, high] = carbsPerHour(s.sport, m, s.hard, n, tests);
  const gym = ['strength', 'mobility', 'other'].includes(s.sport);
  const after = gym ? 1 : s.kcal > 900 || m >= 120 || (s.hard && m >= 60) ? 3 : m >= 60 || s.hard ? 2 : 1;
  const rate = sweatRate(tests, s.sport), fluid = rate ? [rate * 600, rate * 800].map(x => clamp(round(x, 50), 250, 1100)) : m >= 60 ? [450, 750] : [0, 500];
  const salty = tests.filter(t => t.kind === 'sweat' && t.sodium_mg_l), perL = salty.length ? sum(salty, t => t.sodium_mg_l) / salty.length : 0;
  return {
    before: { level: before, carbs: round([0, 0.4, 0.75, 1.3][before] * kg) },
    during: { low, high, total: round(((low + high) / 2) * h), fluid, tested: Boolean(rate),
      sodium: m < 60 || gym ? null : perL ? fluid.map(f => round((f / 1000) * perL, 50)) : [300, 600] },
    after: { level: after, carbs: round([0, 0.4, 0.8, 1.2][after] * kg), protein: round((after === 1 && !gym ? 0.3 : 0.4) * kg) },
  };
}
// The same grams per hour, said three ways.
export function fuelIdeas(low, high, sport) {
  const g = (low + high) / 2, scoops = Math.floor(g / 40), rest = Math.round((g - scoops * 40) / 25);
  if (!g) return [];
  return [
    `Gels: one 25 g gel every ${round(60 / (g / 25))} minutes with a few sips of water.`,
    scoops ? `Bottle: ${scoops * 40} g of carb drink mix an hour${rest ? `, plus ${rest} gel${rest > 1 ? 's' : ''}` : ''}.` : 'Bottle: 20 oz of sports drink an hour.',
    sport === 'bike' || sport === 'brick' ? `Real food on the bike: ${g < 45 ? 'a banana and a few chews' : g < 65 ? 'a banana and a fig bar' : 'a fig bar pack, a banana and a few chews'} an hour.`
      : `Chews: ${Math.max(3, Math.round(g / 8))} pieces an hour, spread out.`,
  ];
}

// --- Races ---
const leg = (sport, s, i) => ({ sport, s, if: i });
export const RACES = { // name, legs with a typical time and effort
  sprint: ['Sprint triathlon', [leg('swim', 900, 0.95), leg('bike', 2400, 0.92), leg('run', 1500, 0.96)]],
  olympic: ['Olympic triathlon', [leg('swim', 1680, 0.94), leg('bike', 4200, 0.88), leg('run', 2880, 0.93)]],
  half: ['Half distance (70.3)', [leg('swim', 2280, 0.9), leg('bike', 10200, 0.8), leg('run', 6900, 0.86)]],
  full: ['Full distance (140.6)', [leg('swim', 4500, 0.85), leg('bike', 21600, 0.7), leg('run', 15300, 0.75)]],
  k5: ['5K', [leg('run', 1500, 1.04)]], k10: ['10K', [leg('run', 3000, 1)]],
  halfmar: ['Half marathon', [leg('run', 6600, 0.94)]], marathon: ['Marathon', [leg('run', 13800, 0.88)]],
  ultra: ['Ultra run', [leg('run', 21600, 0.72)]], ride: ['Long ride or bike race', [leg('bike', 18000, 0.75)]],
  swim: ['Open water swim', [leg('swim', 2700, 0.92)]],
};
export const raceLegs = r => (RACES[r.type] || RACES.k10)[1].map(L => ({ ...L, s: +r.legs?.[L.sport] || L.s }));
export const raceSeconds = r => sum(raceLegs(r), L => L.s);
export const isLong = r => raceSeconds(r) >= 5400;

function raceSession(r, a, n) {
  const s = session({ key: `r:${r.id}`, sport: 'race', title: r.name, race: r, hard: true, at: hm(r.start || '07:00') }, raceLegs(r), a, n);
  return { ...s, start: s.at, end: s.at + s.seconds / 60 };
}
// The whole race day: what to eat before, during each leg, and after.
export function racePlan(r, a, tests = []) {
  const n = setup(a), kg = refKg(n), start = hm(r.start || '07:00'), legs = raceLegs(r), secs = raceSeconds(r), m = secs / 60;
  const sodium = m >= 90 ? '500 to 1,000 mg' : '300 to 500 mg';
  const mealC = round(clamp((m >= 180 ? 2.5 : m >= 90 ? 2 : 1.2) * kg, 50, 220));
  let t = start;
  const during = legs.map(L => {
    const [lo, hi] = carbsPerHour(L.sport, L.sport === 'swim' ? 0 : m, true, n, tests); // total race time sets the need, not one leg
    const h = L.s / 3600, f = fuelFor({ sport: L.sport, seconds: Math.max(L.s, 3600), hard: true, kcal: 0 }, a, tests).during;
    const out = { sport: L.sport, start: t, seconds: L.s, low: lo, high: hi, total: round(((lo + hi) / 2) * h), fluid: L.sport === 'swim' ? null : f.fluid, sodium: L.sport === 'swim' ? null : f.sodium };
    t += L.s / 60;
    return out;
  });
  const carbs = sum(during, d => d.total);
  return {
    start, finish: t, seconds: secs, carbs, during,
    load: isLong(r) ? { perKg: loadPerKg(r, n), carbs: round(loadPerKg(r, n) * kg, 10), days: [addDays(r.date, -2), addDays(r.date, -1)] } : null,
    before: [
      { t: start - (m >= 90 ? 195 : 150), title: 'Race breakfast', carbs: mealC, protein: 20, fat: 10, text: 'Food you have tested before long sessions. Low fiber, low fat, about 16 oz (500 ml) of fluid.' },
      ...(m >= 60 ? [{ t: start - 60, title: 'Top up', carbs: m >= 90 ? 45 : 25, text: `Sip 16 to 24 oz of sports drink with ${sodium} of sodium.${ageOn(n, r.date) >= 18 ? ' Caffeine, 100 to 200 mg, only if you have practiced with it.' : ''}` }] : []),
      ...(m >= 45 ? [{ t: start - 10, title: 'Last bite', carbs: 25, text: 'One gel or a few chews with a sip of water.' }] : []),
    ],
    after: { carbs: round(clamp(1.2 * kg, 60, 110)), protein: round(clamp(0.5 * kg, 30, 50)) },
    pack: { gels: Math.ceil(carbs / 25), scoops: Math.ceil(sum(during.filter(d => d.sport === 'bike'), d => d.total) / 40), runGels: Math.ceil(sum(during.filter(d => d.sport === 'run'), d => d.total) / 25) },
  };
}
const loadPerKg = (r, n) => (raceSeconds(r) >= 14400 ? 9 : 8) - (n.sex === 'f' ? 1 : 0);

// Twelve weeks of nutrition practice before a long race, one week for a short one.
export function countdown(r) {
  const at = (id, days, title, text) => ({ id, date: addDays(r.date, -days), title, text });
  if (!isLong(r)) return [
    at('try', 14, 'Practice race breakfast', 'Eat it before a hard session at race time and see how it sits.'),
    at('easy', 2, 'Eat normally, drink well', 'No carb load needed for a race this short. Keep fiber and alcohol low the day before.'),
  ];
  return [
    at('sweat', 84, 'Sweat test', 'Weigh in and out of a one hour session at race effort. Repeat it when the weather changes.'),
    at('gut', 77, 'First carb test', 'Find the grams per hour your stomach handles on the bike and the run.'),
    at('sim1', 56, 'Race simulation 1', 'Long session with the breakfast, products and timing you plan to use.'),
    at('load1', 55, 'Carb load rehearsal', 'Run the two day load before a big weekend so race week holds no surprises.'),
    at('gut2', 42, 'Raise the carb target', 'Retest 10 g an hour higher if the last test felt good.'),
    at('sim2', 28, 'Race simulation 2', 'Same plan, closer to race effort. Fix whatever went wrong the first time.'),
    at('heat', 14, 'Heat and dress rehearsal', 'Practice in the clothes, bottles and heat you expect. Buy your race products now.'),
    at('week', 6, 'Race week', 'Stop any calorie cut. Sleep, salt your food, and drop new foods.'),
    at('load', 2, 'Start the carb load', 'Two days of high carb, low fat, low fiber eating. The Plan tab switches over by itself.'),
    at('pack', 1, 'Pack your fuel', 'Lay out bottles and gels, and set two alarms for breakfast.'),
  ];
}

// --- The day ---
// data holds workouts, activities, races and tests covering this day through the next three; log is the day's saved food log.
export function planDay(date, a, { workouts = [], activities = [], races = [], tests = [], log } = {}) {
  const n = setup(a), kg = refKg(n), data = { workouts, activities, races }, skip = new Set(log?.skipped);
  const race = races.find(r => r.date === date), load = !race && races.find(r => isLong(r) && [addDays(date, 1), addDays(date, 2)].includes(r.date));
  const near = race || load || races.some(r => isLong(r) && r.date > date && r.date <= addDays(date, 6));
  const rp = race && racePlan(race, a, tests);
  const sessions = sessionsOn(date, data, a).map(s => ({ ...s, skipped: skip.has(s.key), fuel: rp ? null : fuelFor(s, a, tests) }));
  const on = sessions.filter(s => !s.skipped), work = sum(on, s => s.kcal);
  const rest = resting(n, date), life = rest * (ACTIVITY[n.activity] - 1), burn = rest + life + work;

  // Energy: eat what you burn, adjusted for the goal, and never below a safe floor.
  const goal = n.goal === 'lose' && (near || !canLose(n, date)) ? 'maintain' : n.goal;
  const bigDay = work > 900 || on.some(s => s.hard && s.seconds >= 3600);
  let kcal = goal === 'lose' ? burn - Math.min(500, burn * 0.15) * (bigDay ? 0.5 : 1) : goal === 'gain' ? burn + clamp(burn * 0.1, 200, 450) : work < 150 ? burn * 0.95 : burn;
  kcal = Math.max(kcal, leanKg(n) * 30 + work);

  // Macros: protein by weight, carbs by the work, fat fills the rest inside sensible limits.
  let p = kg * ((goal === 'lose' ? 2.2 : 2) + (ageOn(n, date) >= 40 ? 0.2 : 0));
  const burnt = sum(on, s => (s.kcal * clamp(1.3 * s.if - 0.33, 0.4, 0.95)) / 4), need = 2 * kg + burnt; // harder work burns more of its energy as carbs
  let f = clamp((kcal - 4 * p - 4 * need) / 9, (goal === 'lose' ? 0.8 : 0.9) * kg, Math.max(1.6 * kg, (kcal * 0.25) / 9));
  let c = Math.max((kcal - 4 * p - 9 * f) / 4, (goal === 'lose' ? 1.5 : 2) * kg);
  if (c > 12 * kg) { c = 12 * kg; f = (kcal - 4 * p - 4 * c) / 9; }
  const during = rp ? rp.carbs : sum(on, s => s.fuel.during.total);
  if (load) { c = loadPerKg(load, n) * kg; p = 1.6 * kg; f = 0.8 * kg; }
  if (race && isLong(race)) { c = during + 8 * kg; f = 1.4 * kg; } // nobody eats back a long race in one afternoon

  const meals = placeMeals(n, on, rp, kg);
  const tomorrow = sessionsOn(addDays(date, 1), data, a).find(s => s.start < 660 && (s.seconds >= 7200 || (s.hard && s.seconds >= 3600)));
  share(meals, 'c', c - during, m => m.w * (m.pre || m.post ? 1.15 : 1), 0.15 * kg);
  const dinner = tomorrow && !load && !race && meals.find(m => m.key === 'dinner');
  if (dinner) { dinner.c += 0.7 * kg; dinner.note = `Extra carbs tonight for ${tomorrow.title} tomorrow. ${dinner.note || ''}`.trim(); }
  share(meals, 'p', p, m => m.w, 5);
  share(meals, 'f', f, m => m.w * (m.pre ? 0.6 : 1), 2);
  for (const m of meals) {
    for (const k of ['c', 'p', 'f']) m[k] = round(m[k]);
    m.plan = { c: m.c, p: m.p, f: m.f };
  }

  // What has been logged so far, by meal. Food logged to a slot that is not on the plan still shows.
  const items = log?.items || [];
  for (const key of new Set(items.map(x => x.m).filter(k => k !== 'during')))
    if (!meals.some(m => m.key === key)) meals.push({ key, name: MEALS[key]?.[0] || { pre: 'Pre-workout snack', post: 'Recovery snack' }[key] || 'Snack', t: n.meals[key] ? hm(n.meals[key]) : 1200, c: 0, p: 0, f: 0, plan: { c: 0, p: 0, f: 0 }, extra: true });
  for (const m of meals) { m.items = items.filter(x => x.m === m.key); m.eaten = addUp(m.items.map(x => x.v)); m.skipped = skip.has(m.key); }
  const eaten = addUp(items.map(x => x.v)), eatenDuring = addUp(items.filter(x => x.m === 'during').map(x => x.v));
  const goalOf = k => sum(meals, m => m.plan[k]) + (k === 'c' ? during : 0);
  const total = { c: goalOf('c'), p: goalOf('p'), f: goalOf('f') };
  total.k = round(4 * total.p + 9 * total.f + 4 * total.c, 10);

  // Smart adjustments: spread what is still owed across the meals not eaten yet.
  const open = meals.filter(m => !m.items.length && !m.skipped && !m.fixed && !m.extra);
  if (n.smart && open.length && meals.some(m => m.items.length || m.skipped)) {
    const closed = meals.filter(m => !open.includes(m) && !m.items.length && !m.skipped); // fixed snacks still to come
    for (const [k, i] of [['p', 1], ['f', 2], ['c', 3]]) {
      const left = total[k] - eaten[i] - sum(closed, m => m.plan[k]) - (k === 'c' ? Math.max(0, during - eatenDuring[3]) : 0);
      const x = clamp(left / (sum(open, m => m.plan[k]) || 1), 0.5, 1.6);
      open.forEach(m => { m[k] = round(m.plan[k] * x); });
    }
    open.forEach(m => { m.moved = Math.abs(m.c - m.plan.c) >= 10 || Math.abs(m.p - m.plan.p) >= 10; });
  }
  for (const m of meals) { m.k = round(4 * m.p + 9 * m.f + 4 * m.c, 10); m.level = mealLevel(m.items.length && m.extra ? m.eaten[3] : m.c, kg); }

  const level = race || load ? 3 : dayLevel(burnt, kg);
  return {
    date, n, kg, level, total, eaten, during, eatenDuring, sessions, race, racePlan: rp, load, goal,
    meals: meals.sort((x, y) => x.t - y.t), items,
    title: race ? 'Race day' : load ? 'Carb load day' : work < 50 ? 'Rest day, low carb' : `${LEVEL[level]} carb day`,
    fiber: race || load ? 20 : clamp(round(total.k * 0.014), 25, 40),
    fluid_ml: round(35 * n.weight_kg + sum(on, s => (rp ? 600 : (s.fuel.during.fluid[0] + s.fuel.during.fluid[1]) / 2) * s.seconds / 3600), 100),
    energy: { rest: round(rest, 10), life: round(life, 10), work: round(work, 10), goal: total.k - round(rest, 10) - round(life, 10) - round(work, 10) },
  };
}

// Put meals around the day's sessions, and add small snacks where training leaves a gap.
function placeMeals(n, on, rp, kg) {
  let meals = Object.entries(MEALS).filter(([k]) => n.meals[k]).map(([key, [name, w]]) => ({ key, name, w, t: hm(n.meals[key]), snack: key.startsWith('snack') }));
  if (rp) { // race day has its own morning
    const pre = rp.before.map((b, i) => ({ key: `race${i}`, name: b.title, t: b.t, w: 0, fixed: true, c: b.carbs, p: b.protein || 0, f: b.fat || 0, note: b.text, snack: i > 0 }));
    const post = { key: 'post', name: 'Recovery meal', t: rp.finish + 30, w: 1, c: rp.after.carbs, p: rp.after.protein, f: 15, fixed: true, note: 'Within an hour of finishing. Then keep drinking through the afternoon.' };
    return [...pre, post, ...meals.filter(m => m.t > rp.finish + 105)];
  }
  const drop = new Set();
  for (const s of on) for (const m of meals) {
    if (m.t <= s.start - 45 || m.t >= s.end + 15) continue;
    if (m.key === 'breakfast' && (s.start >= 450 || s.seconds >= 9000)) m.t = Math.max(270, s.start - (s.seconds >= 9000 ? 90 : 75));
    else if (m.snack) drop.add(m); // the session's own fuel covers it
    else m.t = Math.round(s.end + 30);
  }
  meals = meals.filter(m => !drop.has(m) && !(m.snack && meals.some(o => !o.snack && Math.abs(o.t - m.t) < 75)));
  const add = m => { while (meals.some(o => o.key === m.key)) m.key += '2'; meals.push({ snack: true, fixed: true, w: 0, ...m }); };
  for (const s of on) {
    const { before, after } = s.fuel, early = s.start < 540, by = clock(s.start);
    const prev = meals.filter(m => m.t <= s.start - 20).sort((x, y) => y.t - x.t)[0];
    if (before.level && (!prev || s.start - prev.t > 240)) {
      add({ key: 'pre', name: early ? 'Early snack' : 'Pre-workout snack', t: s.start - (before.level > 1 ? 60 : 45), c: Math.min(before.carbs, round(kg)), p: 5, f: before.level > 1 ? 5 : 0, pre: s.key,
        note: `Easy to digest, before ${s.title} at ${by}. Keep fat and fiber low.` });
    } else if (!before.level && !prev && !n.fasted) {
      add({ key: 'pre', name: 'Early snack', t: s.start - 30, c: 20, p: 0, f: 0, pre: s.key, note: `A few bites before ${s.title}, like half a banana.` });
    } else if (before.level && prev) {
      prev.pre = s.key; prev.c = Math.max(prev.c || 0, before.carbs);
      if (s.start - prev.t <= 120) prev.cap = 1.6 * kg; // any more would still be in the stomach
      prev.note ||= s.start - prev.t <= 150 ? `Fuels ${s.title} at ${by}. Go easy on fat and fiber.` : `Sets you up for ${s.title} at ${by}.`;
    }
    const next = meals.filter(m => m.t >= s.end - 5).sort((x, y) => x.t - y.t)[0];
    if (next && next.t - s.end <= 75) {
      next.post = s.key; next.c = Math.max(next.c || 0, after.carbs); next.p = Math.max(next.p || 0, after.protein);
      next.note = after.level > 1 ? `Refills you after ${s.title}. Eat within an hour of finishing.` : next.note || `Protein within an hour or two of ${s.title}.`;
    } else if (after.level > 1 || s.sport === 'strength') {
      add({ key: 'post', name: 'Recovery snack', t: Math.round(s.end + 15), c: after.carbs, p: after.protein, f: 5, post: s.key, note: `Protein and carbs soon after ${s.title}.` });
    }
  }
  return meals;
}

// Split a day's grams across meals by weight. A meal that needs a minimum (m[k]), or has a cap on carbs, is held there.
function share(meals, k, total, weight, floor) {
  const min = new Map(meals.map(m => [m, m[k] || 0])), held = new Map(meals.filter(m => m.fixed).map(m => [m, min.get(m)]));
  for (;;) {
    const free = meals.filter(m => !held.has(m)), left = total - sum([...held.values()], x => x), w = sum(free, weight);
    const part = m => (left * weight(m)) / w, off = free.filter(m => part(m) < min.get(m) || (k === 'c' && part(m) > m.cap));
    if (!off.length) { free.forEach(m => { m[k] = Math.max(floor, part(m)); }); break; }
    off.forEach(m => held.set(m, part(m) < min.get(m) ? min.get(m) : m.cap));
  }
  held.forEach((x, m) => { m[k] = x; });
}

// --- Tests ---
export function sweatResult(t) {
  const lost = t.pre_kg - t.post_kg, sweat = lost + (+t.drank_ml || 0) / 1000 - (+t.urine_ml || 0) / 1000, rate = sweat / (t.minutes / 60);
  return { rate: Math.round(rate * 100) / 100, pct: Math.round((lost / t.pre_kg) * 1000) / 10, drink: [rate * 600, rate * 800].map(x => clamp(round(x, 50), 250, 1100)),
    sodium: t.sodium_mg_l ? round(rate * t.sodium_mg_l, 10) : null };
}
export const carbResult = t => {
  const rate = Math.round(t.grams / (t.minutes / 60));
  return { rate, next: round(t.comfort >= 4 ? rate + 10 : t.comfort === 3 ? rate : Math.max(20, rate - 10)) };
};

// --- Looking back ---
// rows: [{ date, plan (from planDay), log }] oldest first. Returns plain-language observations, most useful first.
export function insights(rows, weights = []) {
  const out = [], logged = rows.filter(r => r.plan.eaten[0] > 0);
  // A day with only a snack logged says nothing about the day, so judge days with at least half the target.
  const full = logged.filter(r => r.plan.eaten[0] >= r.plan.total.k * 0.5), avg = f => sum(full, f) / full.length;
  if (full.length >= 3) {
    const kg = full.at(-1).plan.kg, protein = avg(r => r.plan.eaten[1]), pGoal = avg(r => r.plan.total.p);
    const gap = Math.round(avg(r => r.plan.total.k - r.plan.eaten[0])), floor = avg(r => leanKg(r.plan.n) * 30 + r.plan.energy.work);
    if (avg(r => r.plan.eaten[0]) < floor) out.push(['warn', `You averaged ${Math.round(avg(r => r.plan.eaten[0])).toLocaleString()} kcal, which is low for your training. Under-eating for weeks costs sleep, hormones and bone. Add food around sessions first.`]);
    else if (gap > 300) out.push(['warn', `You ate about ${round(gap, 10)} kcal a day under target. A recovery shake or a bigger lunch closes most of that.`]);
    else out.push(['good', 'Calories are close to target on the days you logged.']);
    if (protein < pGoal * 0.85) out.push(['warn', `Protein averaged ${Math.round(protein)} g (${(protein / kg).toFixed(1)} g per kg) against ${round(pGoal)} g. Add ${round(pGoal - protein)} g at breakfast or as an evening snack.`]);
    else out.push(['good', `Protein averaged ${Math.round(protein)} g a day, on target.`]);
    const big = full.filter(r => r.plan.level === 3), low = full.filter(r => r.plan.level === 1);
    if (big.length) { const x = sum(big, r => r.plan.eaten[3] / r.plan.total.c) / big.length; if (x < 0.8) out.push(['warn', `On high carb days you got ${Math.round(x * 100)}% of the carbs. Those are the sessions that suffer. Fuel during them and eat within an hour after.`]); }
    if (low.length) { const x = sum(low, r => r.plan.eaten[3] / r.plan.total.c) / low.length; if (x > 1.3) out.push(['note', `Low carb days ran ${Math.round((x - 1) * 100)}% over on carbs. Shift some of that to your big days.`]); }
    const fiber = avg(r => r.plan.eaten[4]); if (fiber < 20) out.push(['note', `Fiber averaged ${Math.round(fiber)} g. Beans, oats, berries or a big salad on easy days bring it up.`]);
  } else out.push(['note', `Log three full days to unlock insights. You have ${full.length} so far.`]);
  if (weights.length >= 2) {
    const [w0, w1] = [weights[0], weights.at(-1)], days = (parse(w1.date) - parse(w0.date)) / 864e5, pct = ((w1.kg - w0.kg) / w0.kg) * 100;
    if (days >= 7 && (pct / days) * 7 < -1) out.unshift(['warn', 'Weight is dropping more than 1% a week. That is fast for an athlete in training, so eat a little more.']);
  }
  const checks = rows.map(r => r.log?.checkin).filter(Boolean), mean = k => { const xs = checks.map(c => +c[k]).filter(Boolean); return xs.length >= 3 ? sum(xs, x => x) / xs.length : null; };
  if (mean('sleep') && mean('sleep') < 7) out.push(['note', `Sleep averaged ${mean('sleep').toFixed(1)} hours. Below 7, hunger and cravings usually climb.`]);
  if (mean('energy') && mean('energy') <= 2.5) out.push(['warn', 'Energy has been low in your check-ins. Look at total calories before you look at training.']);
  if (mean('gut') && mean('gut') <= 2.5) out.push(['note', 'Your stomach has been unhappy. Cut fat and fiber before sessions and raise in-session carbs in smaller steps.']);
  return out;
}
