import { useEffect, useRef, useState } from 'react';
import { fmtDuration } from './metrics.js';
import { Icon } from './icons.jsx';

// "1:05:00" -> 3900, "4:30" -> 270, "45" -> 2700 (a bare number means minutes).
function parseClock(text) {
  const s = String(text).trim();
  if (!s) return null;
  const parts = s.split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 1) return Math.round(parts[0] * 60);
  return Math.round(parts.reduce((t, n) => t * 60 + n, 0));
}

// Text box that edits seconds as h:mm:ss and only commits a valid value on blur.
export function ClockInput({ value, onChange, label, placeholder = 'mm:ss', bareSeconds = false, ...rest }) {
  const show = v => (v == null || v === '' ? '' : fmtDuration(+v));
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  function commit() {
    const s = text.trim();
    if (!s) return onChange('');
    // Pace and send-off boxes treat a bare number as seconds, durations as minutes.
    const v = bareSeconds && !s.includes(':') ? Math.round(+s) : parseClock(s);
    if (v == null || Number.isNaN(v)) setText(show(value)); else onChange(v);
  }
  return <input aria-label={label} inputMode="numeric" placeholder={placeholder} value={text}
    onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} {...rest} />;
}

// Text that opens the native date (or month) picker when tapped.
export function DatePick({ value, onChange, label, type = 'date', children }) {
  const ref = useRef();
  function open() {
    const el = ref.current;
    try { el.showPicker(); } catch {
      const v = prompt(`${label} (${type === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'})`, value);
      if (v && (type === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/).test(v)) onChange(v);
    }
  }
  return (
    <span className="datepick">
      <button type="button" className="datepick-btn" aria-label={label} onClick={open}>{children}<Icon name="down" size={14} /></button>
      <input ref={ref} type={type} tabIndex={-1} aria-hidden="true" value={value} onChange={e => onChange(e.target.value)} />
    </span>
  );
}

const UNITS = { m: 1, yd: 0.9144, km: 1000, mi: 1609.344 };

// Number box with a unit picker; stores meters. The unit is the reader's choice, so it sticks even if the parent doesn't keep it.
export function DistanceInput({ meters, unit: given = 'mi', onChange, label }) {
  const [unit, setUnit] = useState(given);
  useEffect(() => setUnit(given), [given]);
  const f = UNITS[unit] || 1;
  const shown = meters === '' || meters == null ? '' : +(meters / f).toFixed(unit === 'm' || unit === 'yd' ? 0 : 2);
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [meters, unit]);
  return (
    <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
      <input aria-label={label} inputMode="decimal" value={text} onChange={e => setText(e.target.value)}
        onBlur={() => { if (text === '') onChange('', unit); else if (+text >= 0) onChange(+text * f, unit); else setText(String(shown)); }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
      <select aria-label={`${label} unit`} value={unit} style={{ width: 64 }} onChange={e => { setUnit(e.target.value); onChange(meters, e.target.value); }}>
        {Object.keys(UNITS).map(u => <option key={u}>{u}</option>)}
      </select>
    </div>
  );
}
