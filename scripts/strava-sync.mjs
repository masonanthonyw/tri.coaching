// Pulls new Strava activities into the app's database for one account. Run by .github/workflows/strava-sync.yml.
// Needs STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, TRI_USERNAME, and STRAVA_REFRESH_TOKEN for the first run
// (Strava rotates refresh tokens, so the latest one is kept in the database; it is useless without the secret).
import { summarize } from '../src/parse.js';
import { trainingLoad } from '../src/metrics.js';
import { encode, readData, writeData } from '../src/firebase.js';

const env = process.env;
const MAX_PER_RUN = 40; // Strava allows 100 requests per 15 minutes; each activity costs 1–2
const SPORT = { Ride: 'bike', VirtualRide: 'bike', GravelRide: 'bike', MountainBikeRide: 'bike', EBikeRide: 'bike',
  Run: 'run', VirtualRun: 'run', TrailRun: 'run', Swim: 'swim', WeightTraining: 'strength', Workout: 'strength',
  Crossfit: 'strength', Yoga: 'mobility', Pilates: 'mobility' };

async function strava(path, token) {
  const res = await fetch(`https://www.strava.com/api/v3${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Strava ${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export function toPoints(streams) {
  const t = streams.time?.data || [];
  return t.map((s, i) => ({
    t: s, hr: streams.heartrate?.data[i], power: streams.watts?.data[i], cad: streams.cadence?.data[i],
    speed: streams.velocity_smooth?.data[i], dist: streams.distance?.data[i], alt: streams.altitude?.data[i],
  }));
}

export async function main() {
  const { data, sha } = await readData();
  if (!data?.users) throw new Error('The database is empty');
  for (const k of ['profiles', 'activities', 'workouts']) data[k] ||= [];
  const user = data.users.find(u => u.email === env.TRI_USERNAME?.trim().toLowerCase());
  if (!user) throw new Error(`No account with username ${env.TRI_USERNAME}`);
  const athlete = data.profiles.find(p => p.id === user.id) || {};
  const state = data.strava || {};

  const tok = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET,
      ...(state.refresh_token || env.STRAVA_REFRESH_TOKEN
        ? { grant_type: 'refresh_token', refresh_token: state.refresh_token || env.STRAVA_REFRESH_TOKEN }
        : { grant_type: 'authorization_code', code: env.STRAVA_CODE }) }), // first run: one-time code from the Authorize page
  }).then(r => r.json());
  if (!tok.access_token) throw new Error(`Strava sign-in failed: ${JSON.stringify(tok)}`);

  // First run goes back BACKFILL_DAYS (default 30); later runs start after the newest synced activity.
  const after = state.after || Math.floor(Date.now() / 1000) - 86400 * (+env.BACKFILL_DAYS || 30);
  const list = [];
  for (let page = 1; list.length < MAX_PER_RUN; page++) {
    const batch = await strava(`/athlete/activities?after=${after}&per_page=50&page=${page}`, tok.access_token);
    list.push(...batch);
    if (batch.length < 50) break;
  }
  list.sort((a, b) => (a.start_date < b.start_date ? -1 : 1));

  let added = 0, newest = after;
  for (const s of list.slice(0, MAX_PER_RUN)) {
    newest = Math.max(newest, Math.floor(Date.parse(s.start_date) / 1000));
    const start = new Date(s.start_date);
    if (data.activities.some(a => a.strava_id === s.id || (a.athlete_id === user.id && a.start_time === start.toISOString()))) continue;
    const sport = SPORT[s.sport_type] || SPORT[s.type] || 'other';
    const streams = await strava(`/activities/${s.id}/streams?keys=time,heartrate,watts,cadence,velocity_smooth,distance,altitude&key_by_type=true`, tok.access_token).catch(() => ({}));
    const a = summarize(sport, start, toPoints(streams), {
      title: s.name, duration_s: s.moving_time, distance_m: s.distance || null, elev_gain_m: s.total_elevation_gain || null,
      avg_hr: s.average_heartrate, max_hr: s.max_heartrate, avg_power: s.average_watts, max_power: s.max_watts,
      np: s.weighted_average_watts, avg_cadence: s.average_cadence, avg_speed: s.average_speed || null,
    });
    // Strava's start_date_local is wall-clock time on the day it happened, which is the calendar day to use.
    a.date = s.start_date_local.slice(0, 10);
    const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...a, ...trainingLoad(a, athlete),
      athlete_id: user.id, source: 'strava', strava_id: s.id, notes: s.description || '' };
    data.activities.push(row);
    const open = data.workouts.filter(w => w.athlete_id === user.id && w.date === row.date && !w.activity_id);
    const match = open.find(w => w.sport === sport) || open.find(w => w.sport === 'brick' && ['bike', 'run'].includes(sport));
    if (match) match.activity_id = row.id;
    added++;
    console.log(`${row.date} ${sport} ${s.name}${match ? ' (matched to plan)' : ''}`);
  }
  // Only move the start point past what was actually processed, so a capped backfill continues next run.
  data.strava = { refresh_token: tok.refresh_token, after: list.length > MAX_PER_RUN ? newest : Math.max(newest, after) };
  await writeData(encode(data), sha);
  console.log(`Added ${added} activit${added === 1 ? 'y' : 'ies'}.`);
}

if (process.argv[1]?.endsWith('strava-sync.mjs')) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
