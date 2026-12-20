import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toB64, fromB64 } from './github.js';

test('base64 round-trips unicode and large payloads', () => {
  const text = JSON.stringify({ note: 'Felt great — 4×1 km @ 3:20/km ✓', big: 'x'.repeat(200000) });
  assert.equal(fromB64(toB64(text)), text);
  assert.equal(fromB64('aGVs\nbG8='), 'hello'); // GitHub wraps base64 in newlines
});
