// Turns .fit / .gpx / .tcx files into activity rows. A multisport FIT (triathlon) gives one row per leg.
import { Decoder, Stream } from '@garmin/fitsdk';
import { normalizedPower, peaks, decoupling } from './metrics.js';

const SPORTS = { cycling: 'bike', biking: 'bike', running: 'run', swimming: 'swim', training: 'strength', fitness_equipment: 'strength' };
export const toSport = s => SPORTS[String(s || '').toLowerCase()] || (/run/i.test(s) ? 'run' : /bik|cycl|ride/i.test(s) ? 'bike' : /swim/i.test(s) ? 'swim' : 'other');

const avg = xs => { const v = xs.filter(x => x != null && x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const max = xs => { const v = xs.filter(x => x != null); return v.length ? Math.max(...v) : null; };
const round = x => (x == null || Number.isNaN(x) ? null : Math.round(x));

// Fill a 1 Hz series so NP and peaks are right even with smart-recording gaps (pauses over 30 s are dropped).
function at1Hz(pts, key) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const gap = i ? Math.min(pts[i].t - pts[i - 1].t, 30) : 1;
    for (let k = 0; k < Math.max(1, gap); k++) out.push(pts[i][key] ?? 0);
  }
  return out;
}

// Build one activity from a list of points { t: seconds from start, hr, power, cad, speed, dist, alt }.
export function summarize(sport, start, pts, extra = {}) {
  const last = pts.at(-1) || {};
  let gain = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i].alt ?? 0) - (pts[i - 1].alt ?? 0);
    if (pts[i].alt != null && pts[i - 1].alt != null && d > 0) gain += d;
  }
  const hasPower = pts.some(p => p.power > 0);
  const hasHr = pts.some(p => p.hr > 0);
  const hasSpeed = pts.some(p => p.speed > 0);
  const power1 = hasPower ? at1Hz(pts, 'power') : [];
  const hr1 = hasHr ? at1Hz(pts, 'hr') : [];
  const speed1 = hasSpeed ? at1Hz(pts, 'speed') : [];
  const duration = extra.duration_s ?? last.t ?? 0;
  const distance = extra.distance_m ?? last.dist ?? null;
  const step = Math.max(1, Math.ceil(pts.length / 600)); // ~600 chart points
  return {
    sport,
    start_time: start?.toISOString() ?? null,
    date: start ? localDate(start) : null,
    title: extra.title || `${sport[0].toUpperCase()}${sport.slice(1)} ${start ? start.toLocaleDateString() : ''}`,
    duration_s: round(duration),
    distance_m: distance,
    elev_gain_m: extra.elev_gain_m ?? (gain || null),
    avg_hr: round(extra.avg_hr ?? avg(pts.map(p => p.hr))),
    max_hr: round(extra.max_hr ?? max(pts.map(p => p.hr))),
    avg_power: hasPower ? round(extra.avg_power ?? avg(pts.map(p => p.power))) : null,
    max_power: hasPower ? round(extra.max_power ?? max(pts.map(p => p.power))) : null,
    np: hasPower ? (extra.np ?? normalizedPower(power1)) : null,
    work_kj: hasPower ? Math.round(power1.reduce((s, v) => s + v, 0) / 1000) : null,
    decoupling: hasHr && (hasPower || hasSpeed) ? decoupling(hasPower ? power1 : speed1, hr1) : null,
    peaks: { power: hasPower ? peaks(power1) : {}, hr: hasHr ? peaks(hr1) : {}, speed: hasSpeed ? peaks(speed1) : {} },
    avg_cadence: round(extra.avg_cadence ?? avg(pts.map(p => p.cad))),
    avg_speed: extra.avg_speed ?? (distance && duration ? distance / duration : null),
    laps: extra.laps || [],
    samples: pts.filter((_, i) => i % step === 0).map(p => [p.t, p.hr ?? null, p.power ?? null, p.speed ?? null, p.alt != null ? Math.round(p.alt) : null, p.cad ?? null]),
  };
}

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function parseFit(arrayBuffer) {
  const decoder = new Decoder(Stream.fromArrayBuffer(arrayBuffer));
  if (!decoder.isFIT()) throw new Error('Not a FIT file');
  const { messages, errors } = decoder.read({ convertDateTimesToDates: true });
  if (errors.length && !messages.recordMesgs?.length) throw new Error(errors[0].message || 'Could not read FIT file');
  const records = messages.recordMesgs || [];
  const sessions = messages.sessionMesgs?.length ? messages.sessionMesgs : [{ startTime: records[0]?.timestamp, sport: messages.sportMesgs?.[0]?.sport }];
  const laps = messages.lapMesgs || [];
  return sessions
    .filter(s => s.sport !== 'transition')
    .map(s => {
      const start = s.startTime ? new Date(s.startTime) : null;
      const end = start && s.totalElapsedTime ? new Date(+start + s.totalElapsedTime * 1000) : null;
      const inSession = ts => !start || (ts >= start && (!end || ts <= end));
      const pts = records.filter(r => r.timestamp && inSession(r.timestamp)).map(r => ({
        t: (r.timestamp - (start || records[0].timestamp)) / 1000,
        hr: r.heartRate, power: r.power, cad: r.cadence,
        speed: r.enhancedSpeed ?? r.speed, dist: r.distance, alt: r.enhancedAltitude ?? r.altitude,
      }));
      const sport = toSport(s.sport);
      return summarize(sport, start, pts, {
        duration_s: s.totalTimerTime, distance_m: s.totalDistance, elev_gain_m: s.totalAscent,
        avg_hr: s.avgHeartRate, max_hr: s.maxHeartRate, avg_power: s.avgPower, max_power: s.maxPower,
        np: s.normalizedPower, avg_cadence: s.avgCadence, avg_speed: s.enhancedAvgSpeed ?? s.avgSpeed,
        laps: laps.filter(l => l.startTime && inSession(new Date(l.startTime))).map(l => ({
          duration_s: round(l.totalTimerTime), distance_m: l.totalDistance, avg_hr: round(l.avgHeartRate),
          avg_power: round(l.avgPower), avg_speed: l.enhancedAvgSpeed ?? l.avgSpeed, avg_cadence: round(l.avgCadence),
        })),
      });
    });
}

// GPX and TCX are XML; needs the browser's DOMParser.
export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Could not read file');
  const val = (el, name) => { const n = el.getElementsByTagNameNS('*', name)[0]; return n ? parseFloat(n.textContent) : undefined; };
  const isTcx = doc.getElementsByTagNameNS('*', 'TrainingCenterDatabase').length > 0;
  const nodes = [...doc.getElementsByTagNameNS('*', isTcx ? 'Trackpoint' : 'trkpt')];
  const times = nodes.map(n => new Date(n.getElementsByTagNameNS('*', isTcx ? 'Time' : 'time')[0]?.textContent));
  const start = times.find(t => !Number.isNaN(+t)) || null;
  let dist = 0;
  const pts = nodes.map((n, i) => {
    let d = isTcx ? val(n, 'DistanceMeters') : undefined;
    if (!isTcx && i) {
      dist += haversine(nodes[i - 1], n);
      d = dist;
    }
    return {
      t: start ? (times[i] - start) / 1000 : i,
      hr: isTcx ? val(n, 'Value') : val(n, 'hr'),
      power: isTcx ? val(n, 'Watts') : (val(n, 'power') ?? val(n, 'PowerInWatts')),
      cad: isTcx ? val(n, 'Cadence') ?? val(n, 'RunCadence') : val(n, 'cad'),
      speed: isTcx ? val(n, 'Speed') : undefined,
      dist: d,
      alt: isTcx ? val(n, 'AltitudeMeters') : val(n, 'ele'),
    };
  });
  const sportAttr = isTcx ? doc.getElementsByTagNameNS('*', 'Activity')[0]?.getAttribute('Sport')
    : doc.getElementsByTagNameNS('*', 'type')[0]?.textContent;
  const name = doc.getElementsByTagNameNS('*', 'name')[0]?.textContent;
  return [summarize(toSport(sportAttr), start, pts, { title: name })];
}

function haversine(a, b) {
  const r = Math.PI / 180, R = 6371000;
  const [la1, lo1, la2, lo2] = [a.getAttribute('lat'), a.getAttribute('lon'), b.getAttribute('lat'), b.getAttribute('lon')].map(Number);
  const h = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export async function parseFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.fit')) return parseFit(await file.arrayBuffer());
  if (name.endsWith('.gpx') || name.endsWith('.tcx')) return parseXml(await file.text());
  throw new Error(`${file.name}: use a .fit, .gpx or .tcx file`);
}
