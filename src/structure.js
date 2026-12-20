// Structured workouts: steps and repeat blocks, their real-world targets, and planned time, distance and TSS.
import { MILE, YD100, fmtDuration, fmtPace } from './metrics.js';

export const PHASES = { warmup: 'Warm up', active: 'Interval', recovery: 'Recovery', rest: 'Rest', cooldown: 'Cool down' };
const PHASE_INTENSITY = { warmup: 0.65, active: 0.8, recovery: 0.55, rest: 0, cooldown: 0.6 };
export const STROKES = ['Free', 'Back', 'Breast', 'Fly', 'IM', 'Choice', 'Kick', 'Pull', 'Drill'];
export const EQUIPMENT = ['Pull buoy', 'Paddles', 'Fins', 'Snorkel', 'Band', 'Kickboard'];

// Which target types make sense per sport.
export const TARGETS_FOR = {
  bike: ['power', 'hr', 'rpe', 'none'], run: ['pace', 'power', 'hr', 'rpe', 'none'],
  swim: ['pace', 'hr', 'rpe', 'none'], other: ['hr', 'rpe', 'none'],
};
export const TARGET_LABEL = { power: 'Power', pace: 'Pace', hr: 'Heart rate', rpe: 'RPE', none: 'No target' };

export const newStep = (phase = 'active', sport) => ({
  kind: 'step', phase, name: '', sport,
  dur: { type: 'time', value: phase === 'active' ? 300 : 600 },
  target: { type: 'none', mode: 'pct', low: '', high: '' },
  cadence: { low: '', high: '' }, swim: { stroke: 'Free', equipment: [], sendoff: '' }, notes: '',
});
export const newRepeat = sport => ({ kind: 'repeat', reps: 4, steps: [newStep('active', sport), newStep('recovery', sport)] });

// Expand repeat blocks into a flat list of steps, tagged with the sport each runs in.
export function flatten(items, sport) {
  return items.flatMap(it => it.kind === 'repeat'
    ? Array.from({ length: Math.max(1, +it.reps || 1) }, () => flatten(it.steps, sport)).flat()
    : [{ ...it, sport: sport === 'brick' ? it.sport || 'bike' : sport }]);
}

const threshold = (sport, a) => ({
  // shortcut: without thresholds, assume an 8:00/mi run and 1:45/100yd swim so distance steps still get a time.
  runSpeed: MILE / (a.run_threshold_pace || 480),
  swimSpeed: YD100 / (a.swim_css || 105),
  ftp: sport === 'run' ? a.run_ftp : a.ftp,
});
const mid = t => { const lo = +t.low || 0, hi = +t.high || lo; return (lo + hi) / 2; };

// Effort as a fraction of threshold (1 = threshold).
export function intensity(step, a) {
  const t = step.target || {}, m = mid(t);
  if (step.phase === 'rest') return 0;
  if (!m || t.type === 'none') return PHASE_INTENSITY[step.phase] ?? 0.7;
  if (t.type === 'rpe') return 0.45 + m * 0.055;
  if (t.mode === 'pct') return m / 100;
  if (t.type === 'power') { const ftp = threshold(step.sport, a).ftp; return ftp ? m / ftp : 0.75; }
  if (t.type === 'hr') return a.lthr ? m / a.lthr : 0.75;
  if (t.type === 'pace') { // absolute pace in seconds per mile (run) or per 100 yd (swim)
    const ref = step.sport === 'swim' ? a.swim_css || 105 : a.run_threshold_pace || 480;
    return ref / m;
  }
  return 0.7;
}

// Expected speed in m/s, used to turn distance steps into time and time steps into distance.
export function speed(step, a) {
  const th = threshold(step.sport, a), i = intensity(step, a) || 0.5;
  const t = step.target || {};
  if (t.type === 'pace' && t.mode === 'abs' && mid(t)) return (step.sport === 'swim' ? YD100 : MILE) / mid(t);
  if (step.sport === 'swim') return th.swimSpeed * i;
  if (step.sport === 'run') return th.runSpeed * i;
  if (step.sport === 'bike') return 8.9 * Math.cbrt(i / 0.75); // shortcut: ~20 mph at endurance effort; bike speed varies too much to model
  return 0;
}

export function stepSeconds(step, a) {
  if (step.dur.type === 'time') return +step.dur.value || 0;
  if (step.dur.type === 'distance') { const v = speed(step, a); return v ? (+step.dur.value || 0) / v : 0; }
  return 0; // open step: ends with the lap button
}
export function stepMeters(step, a) {
  if (step.dur.type === 'distance') return +step.dur.value || 0;
  if (step.dur.type === 'time') return (+step.dur.value || 0) * speed(step, a);
  return 0;
}

export function planSummary(items, sport, a) {
  const flat = flatten(items, sport);
  let seconds = 0, meters = 0, tss = 0;
  for (const st of flat) {
    const s = stepSeconds(st, a), i = intensity(st, a);
    seconds += s; meters += stepMeters(st, a);
    tss += (s / 3600) * (st.sport === 'swim' ? i ** 3 : i * i) * 100;
  }
  return { seconds: Math.round(seconds), meters: Math.round(meters), tss: Math.round(tss), if: seconds ? Math.round(Math.sqrt(tss / (seconds / 36)) * 100) / 100 : 0, steps: flat.length };
}

// Human-readable target, e.g. "238–250 W (95–100% FTP)".
export function targetText(step, a) {
  const t = step.target || {}, lo = +t.low || 0, hi = +t.high || lo;
  if (!lo || t.type === 'none') return '';
  const r = (f, unit) => `${f(lo)}${hi !== lo ? `–${f(hi)}` : ''}${unit}`;
  const sport = step.sport;
  if (t.type === 'rpe') return r(x => x, ' RPE');
  if (t.type === 'power') {
    const ftp = threshold(sport, a).ftp;
    if (t.mode === 'abs') return r(x => x, ' W') + (ftp ? ` (${r(x => Math.round(x / ftp * 100), '% FTP')})` : '');
    return (ftp ? r(p => Math.round(ftp * p / 100), ' W') + ' · ' : '') + r(x => x, '% FTP');
  }
  if (t.type === 'hr') {
    if (t.mode === 'abs') return r(x => x, ' bpm');
    return (a.lthr ? r(p => Math.round(a.lthr * p / 100), ' bpm') + ' · ' : '') + r(x => x, '% LTHR');
  }
  if (t.type === 'pace') {
    const unit = sport === 'swim' ? ' /100yd' : ' /mi';
    if (t.mode === 'abs') return r(x => fmtDuration(x), unit);
    const base = sport === 'swim' ? YD100 / (a.swim_css || 105) : MILE / (a.run_threshold_pace || 480);
    const per = sport === 'swim' ? YD100 : MILE;
    // Faster pace is a higher %, so the high % gives the quicker end of the range.
    return `${fmtPace(base * hi / 100, per)}–${fmtPace(base * lo / 100, per)}${unit} · ${r(x => x, '% threshold')}`;
  }
  return '';
}

export function durationText(step) {
  if (step.dur.type === 'open') return 'Lap button';
  if (step.dur.type === 'time') return fmtDuration(+step.dur.value || 0);
  const m = +step.dur.value || 0;
  if (step.sport === 'swim') return `${Math.round(m / 0.9144)} yd`;
  return m >= 1000 ? `${(m / MILE).toFixed(2)} mi` : `${Math.round(m)} m`;
}

// Plain-text version of a workout for notes, printing, or texting to an athlete.
export function describe(items, sport, a, depth = 0) {
  const pad = '  '.repeat(depth);
  return items.map(it => {
    if (it.kind === 'repeat') return `${pad}${it.reps} x\n${describe(it.steps, sport, a, depth + 1)}`;
    const st = { ...it, sport: sport === 'brick' ? it.sport || 'bike' : sport };
    const bits = [durationText(st), PHASES[st.phase], st.name, targetText(st, a),
      st.cadence?.low && `${st.cadence.low}${st.cadence.high ? '–' + st.cadence.high : ''} rpm`,
      st.sport === 'swim' && st.swim?.stroke !== 'Free' && st.swim?.stroke,
      st.sport === 'swim' && st.swim?.equipment?.length && st.swim.equipment.join(', '),
      st.sport === 'swim' && st.swim?.sendoff && `on ${st.swim.sendoff}`, st.notes].filter(Boolean);
    return pad + bits.join(' · ');
  }).join('\n');
}
