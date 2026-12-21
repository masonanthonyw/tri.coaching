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
  if (a.rpe) return done(0.45 + a.rpe * 0.055, 'rpe'); // session RPE, e.g. for strength
  return { tss: null, intensity: null, tss_method: null };
}

// Best average over each window (seconds) from a 1 Hz series.
export const PEAK_WINDOWS = [5, 15, 30, 60, 300, 600, 1200, 1800, 3600];
export function peaks(series, windows = PEAK_WINDOWS) {
  const out = {};
  for (const w of windows) {
    if (series.length < w) break;
    let sum = 0, best = 0;
    for (let i = 0; i < series.length; i++) {
      sum += series[i] || 0;
      if (i >= w) sum -= series[i - w] || 0;
      if (i >= w - 1 && sum > best) best = sum;
    }
    out[w] = Math.round((best / w) * 100) / 100;
  }
  return out;
}

// Aerobic decoupling: % drop in output per heartbeat from the first half to the second half.
export function decoupling(output, hr) {
  const n = Math.min(output.length, hr.length);
  if (n < 1200) return null; // needs ~20 min
  const ef = (a, b) => {
    let o = 0, h = 0;
    for (let i = a; i < b; i++) { o += output[i] || 0; h += hr[i] || 0; }
    return h ? o / h : 0;
  };
  const e1 = ef(0, n >> 1), e2 = ef(n >> 1, n);
  return e1 ? Math.round(((e1 - e2) / e1) * 1000) / 10 : null;
}

// Seconds in each zone from chart samples [t, ...values]; zones are [name, lowPct, highPct] of a threshold.
export function timeInZones(samples, idx, base, zones) {
  const secs = zones.map(() => 0);
  for (let i = 1; i < samples.length; i++) {
    const v = samples[i][idx];
    if (v == null) continue;
    const pct = (v / base) * 100;
    let z = zones.findIndex(([, , hi]) => pct <= hi + 0.999);
    if (z < 0) z = zones.length - 1;
    secs[z] += Math.min(samples[i][0] - samples[i - 1][0], 60);
  }
  return secs;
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
export const HR_ZONES = [['Z1 Recovery', 0, 81], ['Z2 Aerobic', 82, 89], ['Z3 Tempo', 90, 93], ['Z4 Threshold', 94, 99], ['Z5 VO2max', 100, 150]];
// Run pace zones as % of threshold speed (Friel-style).
export const PACE_ZONES = [['Z1 Recovery', 0, 77], ['Z2 Aerobic', 78, 87], ['Z3 Tempo', 88, 94], ['Z4 Threshold', 95, 100], ['Z5 VO2max', 101, 200]];
export const PEAK_LABELS = { 5: '5s', 15: '15s', 30: '30s', 60: '1m', 300: '5m', 600: '10m', 1200: '20m', 1800: '30m', 3600: '60m' };
export const ZONE_COLORS = ['#9CA3AF', '#2563EB', '#16A34A', '#EAB308', '#EA580C', '#DC2626'];
