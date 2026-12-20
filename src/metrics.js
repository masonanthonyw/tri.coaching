// Pure training-load math. Units: seconds, meters, m/s, watts. Tested in metrics.test.js.

export const MILE = 1609.344;
export const YD100 = 91.44;

// Normalized power: 30 s rolling average, raised to the 4th power, averaged, 4th root. Needs ~1 Hz samples.
export function normalizedPower(power) {
  const p = power.map(v => v ?? 0);
  if (p.length < 30) return null;
  let sum = 0, acc = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    sum += p[i];
    if (i >= 30) sum -= p[i - 30];
    if (i >= 29) { acc += (sum / 30) ** 4; n++; }
  }
  return Math.round((acc / n) ** 0.25);
}

// TSS = hours x IF^2 x 100, where IF is effort relative to threshold.
export const tssFrom = (seconds, intensity) => (seconds / 3600) * intensity * intensity * 100;

// Pick the best available load estimate, like TrainingPeaks: power, then pace, then HR.
export function trainingLoad(a, athlete) {
  const s = a.duration_s;
  if (!s) return { tss: null, intensity: null, tss_method: null };
  const done = (intensity, tss_method) =>
    ({ tss: Math.round(tssFrom(s, intensity) * 10) / 10, intensity: Math.round(intensity * 100) / 100, tss_method });
  if (a.sport === 'bike' && a.np && athlete.ftp) return done(a.np / athlete.ftp, 'power');
  if (a.sport === 'run' && a.np && athlete.run_ftp) return done(a.np / athlete.run_ftp, 'power');
  // shortcut: run pace TSS uses average pace, not grade-adjusted pace; hilly runs read low.
  if (a.sport === 'run' && a.avg_speed && athlete.run_threshold_pace)
    return done(a.avg_speed / (MILE / athlete.run_threshold_pace), 'pace');
  if (a.sport === 'swim' && a.avg_speed && athlete.swim_css) {
    const i = a.avg_speed / (YD100 / athlete.swim_css);
    return { ...done(i, 'swim'), tss: Math.round((s / 3600) * i ** 3 * 1000) / 10 }; // swim TSS is cubic
  }
  if (a.avg_hr && athlete.lthr) return done(a.avg_hr / athlete.lthr, 'hr');
  return { tss: null, intensity: null, tss_method: null };
}

// Fitness (CTL, 42-day), fatigue (ATL, 7-day), form (TSB = yesterday's CTL - ATL).
// dailyTss: { 'YYYY-MM-DD': tss }. Returns one row per day from start to end.
export function pmc(dailyTss, start, end) {
  const out = [];
  let ctl = 0, atl = 0;
  for (let d = new Date(start + 'T00:00:00Z'); d <= new Date(end + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    const tss = dailyTss[key] || 0;
    const tsb = ctl - atl;
    ctl += (tss - ctl) / 42;
    atl += (tss - atl) / 7;
    out.push({ date: key, tss, ctl, atl, tsb });
  }
  return out;
}

// Planned TSS from structured steps: each step has minutes and a target range as % of threshold.
export function plannedTss(steps) {
  return Math.round(steps.reduce((t, st) => {
    const mid = ((+st.low || 0) + (+st.high || +st.low || 0)) / 2 / 100;
    return t + tssFrom((+st.minutes || 0) * 60, mid || 0.6);
  }, 0));
}

// How close the completed session was to the plan, TrainingPeaks-style colours.
export function compliance(workout, activity, today) {
  if (!activity) return workout.date < today ? 'missed' : 'planned';
  const planned = workout.planned_duration_min * 60 || 0;
  if (!planned) return 'done';
  const r = activity.duration_s / planned;
  if (r >= 0.8 && r <= 1.2) return 'good';
  if (r >= 0.5 && r <= 1.5) return 'partial';
  return 'off';
}

// Formatting (imperial, matching Mason's notes).
// shortcut: imperial only; add a units setting if non-US athletes join.
export const fmtDuration = s => {
  if (s == null) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
export const fmtMiles = m => (m == null ? '' : (m / MILE).toFixed(2) + ' mi');
export const fmtYards = m => (m == null ? '' : Math.round(m / 0.9144) + ' yd');
export const fmtPace = (mps, per = MILE) => (mps ? fmtDuration(per / mps) : '');
export const fmtDistance = (sport, m) => (sport === 'swim' ? fmtYards(m) : fmtMiles(m));
export const fmtSpeedFor = (sport, mps) =>
  !mps ? '' : sport === 'swim' ? fmtPace(mps, YD100) + ' /100yd'
    : sport === 'bike' ? (mps * 2.23694).toFixed(1) + ' mph' : fmtPace(mps) + ' /mi';
export const parsePace = str => { // "7:30" -> 450
  const [m, s] = String(str).split(':').map(Number);
  return Number.isFinite(m) ? m * 60 + (s || 0) : null;
};

// Coggan power zones and Friel HR zones, as % of threshold.
export const POWER_ZONES = [['Z1 Recovery', 0, 55], ['Z2 Endurance', 56, 75], ['Z3 Tempo', 76, 90],
  ['Z4 Threshold', 91, 105], ['Z5 VO2max', 106, 120], ['Z6 Anaerobic', 121, 150]];
export const HR_ZONES = [['Z1', 0, 81], ['Z2', 82, 89], ['Z3', 90, 93], ['Z4', 94, 99], ['Z5', 100, 106]];
