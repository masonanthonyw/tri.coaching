import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPoints } from '../scripts/strava-sync.mjs';
import { summarize } from './parse.js';

test('Strava streams become an activity with power and HR', () => {
  const n = 600, s = k => Array.from({ length: n }, (_, i) => k(i));
  const pts = toPoints({ time: { data: s(i => i) }, watts: { data: s(() => 200) }, heartrate: { data: s(() => 140) }, distance: { data: s(i => i * 9) } });
  const a = summarize('bike', new Date('2026-12-19T15:00:00Z'), pts, { duration_s: n });
  assert.equal(a.avg_power, 200);
  assert.equal(a.avg_hr, 140);
  assert.equal(a.np, 200);
  assert.equal(a.duration_s, n);
});
