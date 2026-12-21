// Reads grocery barcodes (UPC-A, EAN-13, EAN-8) from the camera, since iPad Safari has no barcode reader of its own.
// shortcut: no UPC-E (the short code on small cans), type those digits or add it if people hit it often.

// Widths of the four stripes in each digit, 0 to 9, in sevenths of the digit.
const DIGIT = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(s => [...s].map(Number));
const REVERSED = DIGIT.map(d => [...d].reverse());
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']; // EAN-13's hidden first digit
const sum = xs => xs.reduce((a, b) => a + b, 0);

export function checkDigit(code) { // weights 3,1,3… from the right, leaving out the check digit itself
  const d = [...code].map(Number);
  return (10 - (sum(d.slice(0, -1).reverse().map((x, i) => x * (i % 2 ? 1 : 3))) % 10)) % 10 === d.at(-1);
}

// Stripe widths along a row of brightness values, with the edges placed between pixels.
// Each stretch of the row is split at its own halfway brightness, so shadows and glare on one side don't matter.
function stripes(row) {
  const n = row.length, size = Math.max(10, Math.round(n / 40)), lows = [], highs = [], out = [];
  for (let b = 0; b * size < n; b++) { const part = row.slice(b * size, (b + 1) * size); lows.push(Math.min(...part)); highs.push(Math.max(...part)); }
  const half = lows.map((_, b) => { const lo = Math.min(...lows.slice(Math.max(0, b - 1), b + 2)), hi = Math.max(...highs.slice(Math.max(0, b - 1), b + 2)); return hi - lo < 25 ? 0 : (lo + hi) / 2; }); // too flat: all light
  const diff = i => { const at = (i + 0.5) / size - 0.5, b = Math.min(half.length - 1, Math.max(0, Math.floor(at))), c = Math.min(half.length - 1, b + 1); return row[i] - (half[b] + (half[c] - half[b]) * Math.max(0, at - b)); };
  let last = 0, prev = diff(0), dark = prev < 0;
  const firstDark = dark;
  for (let i = 1; i < n; i++) {
    const d = diff(i);
    if (d < 0 !== dark) { const at = i - d / (d - prev); out.push(at - last); last = at; dark = !dark; }
    prev = d;
  }
  out.push(n - last);
  return { widths: out, firstDark };
}
function digit(w, sets, unit) { // best match for four stripes
  const all = sum(w), scale = 7 / all;
  if (all < unit * 5.6 || all > unit * 8.4) return null;
  let best = null, err = 1.1;
  sets.forEach((set, s) => set.forEach((d, v) => {
    const e = sum(d.map((x, i) => (x - w[i] * scale) ** 2));
    if (e < err) { err = e; best = { v, s, e }; }
  }));
  return best;
}
const even = (w, unit) => w.every(x => x > unit * 0.35 && x < unit * 1.8);
function read(w, i, half) { // half: digits on each side, 6 or 4
  const size = 11 + half * 8, unit = sum(w.slice(i, i + size)) / (11 + half * 14), mid = i + 3 + half * 4;
  const clear = k => k < 1 || k > w.length - 2 || w[k] > unit * 4.5; // blank space is required on both sides
  if (i + size > w.length || !clear(i - 1) || !clear(i + size) || !even(w.slice(i, i + 3), unit) || !even(w.slice(mid, mid + 5), unit) || !even(w.slice(i + size - 3, i + size), unit)) return null;
  let code = '', sides = '', err = 0;
  for (let k = 0; k < half * 2; k++) {
    const at = k < half ? i + 3 + k * 4 : mid + 5 + (k - half) * 4, d = digit(w.slice(at, at + 4), k < half && half === 6 ? [DIGIT, REVERSED] : [DIGIT], unit);
    if (!d) return null;
    code += d.v; err += d.e; if (k < half) sides += 'LG'[d.s];
  }
  if (err / (half * 2) > 0.5) return null;
  if (half === 6) { const first = PARITY.indexOf(sides); if (first < 0) return null; code = first + code; }
  return checkDigit(code) ? code : null;
}
export function readRow(row) {
  const { widths, firstDark } = stripes(row);
  for (const [w, dark] of [[widths, firstDark], [[...widths].reverse(), widths.length % 2 ? firstDark : !firstDark]]) // either way up
    for (let i = dark ? 0 : 1; i + 43 <= w.length; i += 2) {
      const code = read(w, i, 6) || read(w, i, 4);
      if (code) return code;
    }
  return null;
}

// Watch a playing video and call found(code) once the same code is read twice. Returns a stop function.
export function watch(video, found) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  let last = null, timer;
  (function look() {
    const { videoWidth: W, videoHeight: H } = video;
    if (W) {
      canvas.width = W; canvas.height = H;
      ctx.drawImage(video, 0, 0);
      for (let k = 0; k < 15; k++) {
        const { data } = ctx.getImageData(0, Math.round(H * (0.25 + (0.5 * k) / 14)) - 1, W, 3), row = new Float32Array(W);
        for (let x = 0; x < W; x++) for (let y = 0; y < 3; y++) { const p = (y * W + x) * 4; row[x] += (data[p] + data[p + 1] * 2 + data[p + 2]) / 12; }
        const code = readRow(row);
        if (code && code === last) return found(code);
        if (code) last = code;
      }
    }
    timer = setTimeout(look, 90);
  })();
  return () => clearTimeout(timer);
}
