import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode } from './firebase.js';

test('tables survive the trip through Firebase, empty arrays and nulls included', () => {
  const data = { users: [], workouts: [{ id: 'a', steps: [], activity_id: null, title: 'Run — 4×1 km' }] };
  const stored = encode(data);
  assert.equal(typeof stored.workouts, 'string');
  assert.deepEqual(decode(JSON.parse(JSON.stringify(stored))), data);
  assert.equal(decode(null), null);
});
