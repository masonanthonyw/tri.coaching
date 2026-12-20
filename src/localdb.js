// On-device backend with the same API shape as the Supabase calls the app makes.
// Accounts and data live in this browser's IndexedDB, so nothing leaves the device.
// shortcut: accounts are per device (a coach can't see an athlete on another iPad); fill in config.js to switch to Supabase for that.

const DB_NAME = 'tri-coach', KEY = 'state';
const empty = () => ({ users: [], session: null, profiles: [], coach_athletes: [], invites: [], activities: [], workouts: [], comments: [], library: [] });
let state = null;
const listeners = new Set();

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
async function load() {
  if (!state) {
    state = { ...empty(), ...((await idb('readonly', s => s.get(KEY))) || {}) };
    navigator.storage?.persist?.(); // ask Safari not to evict the data
  }
  return state;
}
const save = () => idb('readwrite', s => s.put(state, KEY));

export async function exportData() { return JSON.stringify(await load()); }
export async function importData(json) {
  const next = JSON.parse(json);
  if (!Array.isArray(next.users) || !Array.isArray(next.activities)) throw new Error('Not a Tri Coach backup file');
  state = { ...empty(), ...next, session: state?.session ?? null };
  await save();
}

const uid = () => crypto.randomUUID();
const me = () => state.session?.user.id;
async function hash(password, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + password));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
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
  activities: r => canSee(r.athlete_id), workouts: r => canSee(r.athlete_id), comments: r => canSee(r.athlete_id),
};
const join = (table, r) => table === 'comments' ? { ...r, author: state.profiles.find(p => p.id === r.author_id) }
  : table === 'coach_athletes' ? { ...r, coach: state.profiles.find(p => p.id === r.coach_id) } : r;

class Query {
  constructor(table) { this.table = table; this.filters = []; this.op = 'select'; this.sort = null; }
  select() { this.returning = true; return this; }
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
  then(resolve, reject) { return this.run().then(resolve, reject); }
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
    const data = structuredClone(rows.map(r => join(t, r)));
    if (this.one) return data.length === 1 ? { data: data[0], error: null } : fail('Not found');
    return { data, error: null };
  }
}

const emit = () => listeners.forEach(fn => fn('change', state.session));

export const localClient = {
  local: true,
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
    async getSession() { await load(); return { data: { session: state.session }, error: null }; },
    onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
    async signUp({ email, password, options }) {
      await load();
      email = email.trim().toLowerCase();
      if (state.users.some(u => u.email === email)) return fail('An account with this email already exists on this device');
      const id = uid(), salt = uid();
      state.users.push({ id, email, salt, hash: await hash(password, salt) });
      const { full_name = '', role } = options?.data || {};
      state.profiles.push({ id, full_name, role: role === 'coach' ? 'coach' : 'athlete', created_at: new Date().toISOString() });
      state.session = { user: { id, email } };
      await save(); emit();
      return { data: { session: state.session }, error: null };
    },
    async signInWithPassword({ email, password }) {
      await load();
      const u = state.users.find(x => x.email === email.trim().toLowerCase());
      if (!u || u.hash !== await hash(password, u.salt)) return fail('Wrong email or password');
      state.session = { user: { id: u.id, email: u.email } };
      await save(); emit();
      return { data: { session: state.session }, error: null };
    },
    async signOut() { await load(); state.session = null; await save(); emit(); return { error: null }; },
    async resetPasswordForEmail() { return fail('Password reset needs the online version'); },
    // Accounts never leave this device and whoever holds it can already read them, so a reset here exposes nothing new.
    async resetLocalPassword({ email, password }) {
      await load();
      const u = state.users.find(x => x.email === email.trim().toLowerCase());
      if (!u) return fail('No account with this email here. Safari and the Home Screen app keep separate accounts, so try the other one.');
      u.salt = uid(); u.hash = await hash(password, u.salt);
      state.session = { user: { id: u.id, email: u.email } };
      await save(); emit();
      return { data: { session: state.session }, error: null };
    },
  },
};
