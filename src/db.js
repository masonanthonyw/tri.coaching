// The app's backend: a small query API (shaped like Supabase's) over one online JSON document in Firebase
// (see firebase.js). Which account is signed in stays on each device; everything else is online.
import { encode, readData, writeData } from './firebase.js';

// Activity fields that lists and daily totals need. Leaves out the samples, which are most of the data.
export const ACTIVITY_COLS = 'id, athlete_id, date, start_time, sport, title, duration_s, distance_m, tss, intensity, avg_hr, avg_power, np, avg_speed, work_kj, source, rpe';
const FUEL = ['fuel_days', 'fuel_tests', 'races', 'recipes']; // the Fuel tab's tables, one owner per row
const empty = () => ({ users: [], profiles: [], coach_athletes: [], invites: [], activities: [], workouts: [], comments: [], library: [], ...Object.fromEntries(FUEL.map(t => [t, []])) });
let state = null, sha = null, saving = Promise.resolve(), busy = 0;
let session = JSON.parse(localStorage.getItem('session') || 'null');
const listeners = new Set();

async function load() {
  if (!state) {
    const remote = await readData();
    state = { ...empty(), ...remote.data };
    sha = remote.sha;
  }
  return state;
}
// Saves run one at a time so each one sends the sha the previous one got back.
function save() {
  const snapshot = encode(state);
  saving = saving.catch(() => {}).then(async () => {
    try { sha = await writeData(snapshot, sha); }
    catch (err) { state = null; throw err; } // reload on the next call
  });
  return saving;
}
const emit = (event = 'change') => listeners.forEach(fn => fn(event, session));

// When the app comes back to the front, pick up changes made on another device. That redraws every screen,
// so it waits while something is being filled in: an open workout would lose its edits.
const editing = () => document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, form select');
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !state || editing()) return;
  const remote = await readData().catch(() => null);
  if (remote && remote.sha !== sha && !busy && !editing()) { state = { ...empty(), ...remote.data }; sha = remote.sha; emit('refresh'); }
});

export async function exportData() { return JSON.stringify(await load()); }
export async function importData(json) {
  const next = JSON.parse(json);
  if (!Array.isArray(next.users) || !Array.isArray(next.activities)) throw new Error('Not a Tri Coach backup file');
  await load();
  delete next.session; // older backups carried the device's sign-in
  state = { ...empty(), ...next };
  await save();
}

const uid = () => crypto.randomUUID();
const me = () => session?.user.id;
function setSession(s) {
  session = s;
  s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session');
  emit();
}
// Anyone can read the data, so passwords get a slow salted hash.
const ITER = 210000;
async function hash(password, salt, iterations = ITER) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const fail = message => ({ data: null, error: { message } });
const canSee = athleteId => athleteId === me() || state.coach_athletes.some(l => l.coach_id === me() && l.athlete_id === athleteId);

const DEFAULTS = {
  activities: () => ({ source: 'file', laps: [], samples: [], peaks: {}, title: '' }),
  workouts: () => ({ steps: [], exercises: [], log: {}, title: '', description: '', activity_id: null }),
  library: () => ({ owner_id: me() }),
  comments: () => ({ author_id: me() }),
  invites: () => ({ used_by: null }),
};
// Which rows the signed-in user may touch, mirroring the Supabase row-level security.
const VISIBLE = {
  profiles: r => canSee(r.id) || state.coach_athletes.some(l => l.athlete_id === me() && l.coach_id === r.id),
  coach_athletes: r => r.coach_id === me() || r.athlete_id === me(),
  invites: r => r.coach_id === me(),
  library: r => r.owner_id === me(),
  ...Object.fromEntries(['activities', 'workouts', 'comments', ...FUEL].map(t => [t, r => canSee(r.athlete_id)])),
};
const join = (table, r) => table === 'comments' ? { ...r, author: state.profiles.find(p => p.id === r.author_id) }
  : table === 'coach_athletes' ? { ...r, coach: state.profiles.find(p => p.id === r.coach_id) } : r;

class Query {
  constructor(table) { this.table = table; this.filters = []; this.op = 'select'; this.sort = null; }
  select(cols) { this.cols = cols && /^[\w, ]+$/.test(cols) ? cols.split(', ') : null; return this; } // '*' and joins return whole rows
  order(col, { ascending = true } = {}) { this.sort = [col, ascending]; return this; }
  eq(k, v) { this.filters.push(r => r[k] === v); return this; }
  is(k, v) { this.filters.push(r => (r[k] ?? null) === v); return this; }
  gt(k, v) { this.filters.push(r => r[k] > v); return this; }
  lt(k, v) { this.filters.push(r => r[k] < v); return this; }
  gte(k, v) { this.filters.push(r => r[k] >= v); return this; }
  lte(k, v) { this.filters.push(r => r[k] <= v); return this; }
  insert(rows) { this.op = 'insert'; this.rows = [].concat(rows); return this; }
  update(row) { this.op = 'update'; this.row = row; return this; }
  delete() { this.op = 'delete'; return this; }
  single() { this.one = true; return this; }
  then(resolve, reject) { busy++; return this.run().finally(() => busy--).then(resolve, reject); }
  async run() {
    await load();
    if (!me()) return fail('Not signed in');
    const t = this.table, visible = VISIBLE[t];
    let rows = state[t].filter(r => visible(r) && this.filters.every(f => f(r)));
    if (this.op === 'insert') {
      const added = this.rows.map(r => ({ id: uid(), created_at: new Date().toISOString(), ...DEFAULTS[t]?.(), ...r }));
      if (!added.every(visible)) return fail('Not allowed');
      state[t].push(...added); await save(); rows = added;
    } else if (this.op === 'update') {
      const patch = { ...this.row };
      if (t === 'profiles') delete patch.role;
      rows.forEach(r => Object.assign(r, patch)); await save();
    } else if (this.op === 'delete') {
      const gone = new Set(rows);
      state[t] = state[t].filter(r => !gone.has(r));
      if (t === 'workouts' || t === 'activities') { // cascade like the SQL schema
        const ids = new Set(rows.map(r => r.id));
        state.comments = state.comments.filter(c => !ids.has(c.workout_id) && !ids.has(c.activity_id));
        if (t === 'activities') state.workouts.forEach(w => { if (ids.has(w.activity_id)) w.activity_id = null; });
      }
      await save();
    }
    if (this.sort) {
      const [c, asc] = this.sort;
      rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
    }
    const data = structuredClone(rows.map(r => (this.cols ? Object.fromEntries(this.cols.map(c => [c, r[c]])) : join(t, r))));
    if (this.one) return data.length === 1 ? { data: data[0], error: null } : fail('Not found');
    return { data, error: null };
  }
}

export const db = {
  from: table => new Query(table),
  async rpc(name, { invite_code }) {
    await load();
    if (name !== 'accept_invite') return fail('Unknown function');
    const inv = state.invites.find(i => i.code === String(invite_code).toUpperCase() && !i.used_by);
    if (!inv) return fail('Invite code not found or already used');
    if (inv.coach_id === me()) return fail('You cannot coach yourself');
    if (!state.coach_athletes.some(l => l.coach_id === inv.coach_id && l.athlete_id === me()))
      state.coach_athletes.push({ coach_id: inv.coach_id, athlete_id: me(), created_at: new Date().toISOString() });
    inv.used_by = me();
    await save();
    return { data: null, error: null };
  },
  auth: {
    async getSession() { return { data: { session }, error: null }; },
    onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
    async signUp({ email, password, options }) {
      await load();
      email = email.trim().toLowerCase();
      if (state.users.some(u => u.email === email)) return fail('That username is taken');
      const id = uid(), salt = uid();
      state.users.push({ id, email, salt, iter: ITER, hash: await hash(password, salt) });
      const { full_name = '', role } = options?.data || {};
      state.profiles.push({ id, full_name, role: role === 'coach' ? 'coach' : 'athlete', created_at: new Date().toISOString() });
      await save();
      setSession({ user: { id, email } });
      return { data: { session }, error: null };
    },
    async signInWithPassword({ email, password }) {
      await load();
      const u = state.users.find(x => x.email === email.trim().toLowerCase());
      // Accounts from the first, on-device version have no iter and must reset their password.
      if (!u?.iter || u.hash !== await hash(password, u.salt, u.iter)) return fail('Wrong username or password');
      setSession({ user: { id: u.id, email: u.email } });
      return { data: { session }, error: null };
    },
    async signOut() { setSession(null); return { error: null }; },
    // Anyone can already change the open data, so a reset here exposes nothing new.
    async resetPassword({ email, password }) {
      await load();
      const u = state.users.find(x => x.email === email.trim().toLowerCase());
      if (!u) return fail('No account with that username');
      u.salt = uid(); u.iter = ITER; u.hash = await hash(password, u.salt);
      await save();
      setSession({ user: { id: u.id, email: u.email } });
      return { data: { session }, error: null };
    },
  },
};

// Throw on errors so callers can show them.
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
