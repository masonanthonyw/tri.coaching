import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatten, planSummary, targetText, newStep, describe, intensity } from './structure.js';
import { MILE } from './metrics.js';

const athlete = { ftp: 250, run_threshold_pace: 360, swim_css: 90, lthr: 170 };
const step = (over) => ({ ...newStep('active'), ...over });

test('repeats expand', () => {
  const items = [step({ name: 'wu' }), { kind: 'repeat', reps: 3, steps: [step({ name: 'on' }), step({ name: 'off' })] }];
  assert.equal(flatten(items, 'bike').length, 7);
});

test('one hour at 100% FTP plans 100 TSS', () => {
  const s = planSummary([step({ dur: { type: 'time', value: 3600 }, target: { type: 'power', mode: 'pct', low: 100, high: 100 } })], 'bike', athlete);
  assert.equal(s.tss, 100);
  assert.equal(s.seconds, 3600);
  assert.equal(s.if, 1);
});

test('absolute watts convert through FTP', () => {
  const s = planSummary([step({ dur: { type: 'time', value: 3600 }, target: { type: 'power', mode: 'abs', low: 250, high: 250 } })], 'bike', athlete);
  assert.equal(s.tss, 100);
});

test('distance step at threshold pace takes threshold time', () => {
  const s = planSummary([step({ dur: { type: 'distance', value: MILE }, target: { type: 'pace', mode: 'pct', low: 100, high: 100 } })], 'run', athlete);
  assert.equal(s.seconds, 360);
  assert.equal(s.meters, Math.round(MILE));
});

test('absolute pace target sets speed', () => {
  const st = step({ sport: 'run', target: { type: 'pace', mode: 'abs', low: 360, high: 360 } });
  assert.equal(intensity(st, athlete), 1);
});

test('rest steps add time but no load', () => {
  const s = planSummary([step({ phase: 'rest', dur: { type: 'time', value: 600 } })], 'swim', athlete);
  assert.equal(s.seconds, 600);
  assert.equal(s.tss, 0);
});

test('target text shows real numbers', () => {
  assert.equal(targetText(step({ sport: 'bike', target: { type: 'power', mode: 'pct', low: 95, high: 100 } }), athlete), '238–250 W · 95–100% FTP');
  assert.equal(targetText(step({ sport: 'run', target: { type: 'pace', mode: 'abs', low: 400, high: 420 } }), athlete), '6:40–7:00 /mi');
});

test('brick steps keep their own sport', () => {
  const flat = flatten([step({ sport: 'bike' }), step({ sport: 'run' })], 'brick');
  assert.deepEqual(flat.map(s => s.sport), ['bike', 'run']);
});

test('describe writes a readable plan', () => {
  const txt = describe([{ kind: 'repeat', reps: 2, steps: [step({ dur: { type: 'time', value: 240 }, target: { type: 'power', mode: 'pct', low: 110, high: 120 } })] }], 'bike', athlete);
  assert.match(txt, /^2 x\n {2}4:00 · Interval · 275–300 W/);
});
