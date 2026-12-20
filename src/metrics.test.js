import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizedPower, trainingLoad, pmc, plannedTss, compliance, fmtDuration, MILE, peaks, decoupling, timeInZones } from './metrics.js';

test('steady power: NP equals average', () => {
  assert.equal(normalizedPower(Array(600).fill(200)), 200);
});

test('variable power: NP above average', () => {
  const p = Array.from({ length: 600 }, (_, i) => (Math.floor(i / 60) % 2 ? 300 : 100));
  assert.ok(normalizedPower(p) > 200);
});

test('one hour at FTP is 100 TSS', () => {
  const r = trainingLoad({ sport: 'bike', duration_s: 3600, np: 250 }, { ftp: 250 });
  assert.deepEqual(r, { tss: 100, intensity: 1, tss_method: 'power' });
});

test('run pace TSS: one hour at threshold pace is 100', () => {
  const r = trainingLoad({ sport: 'run', duration_s: 3600, avg_speed: MILE / 360 }, { run_threshold_pace: 360 });
  assert.equal(r.tss, 100);
  assert.equal(r.tss_method, 'pace');
});

test('falls back to HR when no power or pace threshold', () => {
  assert.equal(trainingLoad({ sport: 'bike', duration_s: 3600, avg_hr: 150 }, { lthr: 150 }).tss_method, 'hr');
  assert.equal(trainingLoad({ sport: 'bike', duration_s: 3600 }, {}).tss, null);
});

test('PMC: 42 days of 100 TSS builds CTL toward 100', () => {
  const daily = {};
  for (let i = 1; i <= 42; i++) daily[`2026-01-${String(i).padStart(2, '0')}`] = 100;
  const rows = pmc(daily, '2026-01-01', '2026-01-31');
  assert.equal(rows.length, 31);
  assert.ok(rows.at(-1).ctl > 50 && rows.at(-1).ctl < 60);
  assert.ok(rows.at(-1).atl > rows.at(-1).ctl);
  assert.ok(rows.at(-1).tsb < 0);
});

test('planned TSS from steps', () => {
  assert.equal(plannedTss([{ minutes: 60, low: 100, high: 100 }]), 100);
});

test('compliance colours', () => {
  const w = { date: '2026-01-01', planned_duration_min: 60 };
  assert.equal(compliance(w, null, '2026-01-02'), 'missed');
  assert.equal(compliance(w, null, '2026-01-01'), 'planned');
  assert.equal(compliance(w, { duration_s: 3600 }, '2026-01-02'), 'good');
  assert.equal(compliance(w, { duration_s: 2400 }, '2026-01-02'), 'partial');
  assert.equal(compliance(w, { duration_s: 600 }, '2026-01-02'), 'off');
});

test('peaks find the best window', () => {
  const p = [...Array(100).fill(100), ...Array(60).fill(400), ...Array(100).fill(100)];
  const pk = peaks(p, [5, 60, 120]);
  assert.equal(pk[5], 400);
  assert.equal(pk[60], 400);
  assert.equal(pk[120], 250);
});

test('decoupling: steady output with rising HR is positive', () => {
  const out = Array(2400).fill(200);
  const hr = [...Array(1200).fill(140), ...Array(1200).fill(147)];
  assert.equal(decoupling(out, hr), 4.8);
  assert.equal(decoupling(out.slice(0, 600), hr.slice(0, 600)), null);
});

test('time in zones', () => {
  const s = [[0, 100], [10, 100], [20, 200], [30, 300]];
  assert.deepEqual(timeInZones(s, 1, 200, [['a', 0, 55], ['b', 56, 105], ['c', 106, 999]]), [10, 10, 10]);
});

test('RPE-only sessions still get load', () => {
  assert.equal(trainingLoad({ sport: 'strength', duration_s: 3600, rpe: 10 }, {}).tss_method, 'rpe');
});

test('duration format', () => {
  assert.equal(fmtDuration(3725), '1:02:05');
  assert.equal(fmtDuration(450), '7:30');
});
