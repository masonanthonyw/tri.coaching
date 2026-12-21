import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRow, checkDigit } from './barcode.js';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const flip = s => [...s].map(b => 1 - b).join(''), back = s => [...s].reverse().join('');
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const bars = code => {
  const d = [...code].map(Number), half = d.length === 8 ? 4 : 6, left = half === 4 ? d.slice(0, 4) : d.slice(1, 7), right = d.slice(-half);
  const side = half === 4 ? 'LLLL' : PARITY[d[0]];
  return `101${left.map((x, i) => (side[i] === 'L' ? L[x] : back(flip(L[x])))).join('')}01010${right.map(x => flip(L[x])).join('')}101`;
};
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// A camera row: blurred, noisy, darker toward one side, with text-like clutter around the code.
function photo(code, { px = 4, blur = 1, noise = 0, shade = 0, upsideDown = false } = {}) {
  let bits = bars(code);
  if (upsideDown) bits = back(bits);
  const clutter = Array.from({ length: 30 }, () => (rand() > 0.5 ? 1 : 0)).join('');
  bits = `${clutter}${'0'.repeat(12)}${bits}${'0'.repeat(12)}${clutter}`;
  const n = Math.round(bits.length * px), sharp = Array.from({ length: n }, (_, i) => (bits[Math.floor(i / px)] === '1' ? 45 : 215));
  const r = Math.round(blur * 2);
  return sharp.map((_, i) => {
    let t = 0, w = 0;
    for (let k = -r; k <= r; k++) { const g = Math.exp(-(k * k) / (2 * blur * blur || 1)); t += (sharp[i + k] ?? 200) * g; w += g; }
    return (t / w) * (1 - shade * (i / n)) + (rand() - 0.5) * noise;
  });
}

test('check digits', () => {
  assert.ok(checkDigit('0036000291452'));
  assert.ok(!checkDigit('0036000291453'));
  assert.ok(checkDigit('96385074'));
});

test('reads real-world codes through blur, noise, shadow and either way up', () => {
  for (const code of ['0722252100900', '4006381333931', '5901234123457', '0036000291452', '96385074'])
    for (const how of [{}, { px: 2.7, blur: 1 }, { px: 6.3, blur: 2.2, noise: 24 }, { px: 4.5, blur: 1.5, noise: 16, shade: 0.5 }, { px: 5, noise: 14, upsideDown: true }]) {
      assert.equal(readRow(photo(code, how)), code, `${code} ${JSON.stringify(how)}`);
    }
});

test('noise is not a barcode', () => {
  for (let i = 0; i < 400; i++) assert.equal(readRow(Array.from({ length: 900 }, () => (rand() > 0.5 ? 40 : 210) + rand() * 30)), null);
});
