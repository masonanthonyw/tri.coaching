import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, toSport } from './parse.js';

test('summarize computes totals, NP across recording gaps, and elevation gain', () => {
  // 10 min at 200 W recorded every 2 s, climbing 1 m per point.
  const pts = Array.from({ length: 300 }, (_, i) => ({ t: i * 2, power: 200, hr: 140, dist: i * 16, alt: i }));
  const a = summarize('bike', new Date('2026-05-01T12:00:00Z'), pts);
  assert.equal(a.duration_s, 598);
  assert.equal(a.np, 200);
  assert.equal(a.avg_hr, 140);
  assert.equal(a.elev_gain_m, 299);
  assert.ok(a.samples.length <= 600);
});

test('sport names map to app sports', () => {
  assert.equal(toSport('cycling'), 'bike');
  assert.equal(toSport('Running'), 'run');
  assert.equal(toSport('VirtualRide'), 'bike');
  assert.equal(toSport('open_water_swim'), 'swim');
  assert.equal(toSport('yoga'), 'other');
});
