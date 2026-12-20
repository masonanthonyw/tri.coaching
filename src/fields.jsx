import { useEffect, useState } from 'react';
import { fmtDuration } from './metrics.js';

// "1:05:00" -> 3900, "4:30" -> 270, "45" -> 2700 (a bare number means minutes).
export function parseClock(text) {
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

export const UNITS = { m: 1, yd: 0.9144, km: 1000, mi: 1609.344 };

// Number box with a unit picker; stores meters.
export function DistanceInput({ meters, unit = 'mi', onChange, label }) {
  const f = UNITS[unit] || 1;
  const shown = meters === '' || meters == null ? '' : +(meters / f).toFixed(unit === 'm' || unit === 'yd' ? 0 : 2);
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [meters, unit]);
  return (
    <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
      <input aria-label={label} inputMode="decimal" value={text} onChange={e => setText(e.target.value)}
        onBlur={() => onChange(text === '' ? '' : +text * f, unit)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
      <select aria-label={`${label} unit`} value={unit} style={{ width: 64 }} onChange={e => onChange(meters, e.target.value)}>
        {Object.keys(UNITS).map(u => <option key={u}>{u}</option>)}
      </select>
    </div>
  );
}
