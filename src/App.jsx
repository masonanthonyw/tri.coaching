import { useEffect, useState, useCallback } from 'react';
import { db, q, connect } from './db.js';
import { getToken, NEW_TOKEN_URL, PATH, REPO } from './github.js';
import Calendar from './Calendar.jsx';
import Dashboard from './Dashboard.jsx';
import Athletes from './Athletes.jsx';
import Library from './Library.jsx';
import Settings from './Settings.jsx';

export default function App() {
  const [linked, setLinked] = useState(!!getToken());
  const [session, setSession] = useState(undefined);
  const [rev, setRev] = useState(0); // bumps when another device changed the data, to reload every view
  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'refresh') setRev(r => r + 1); });
    return () => data.subscription.unsubscribe();
  }, [linked]);
  if (!linked) return <Connect onDone={() => setLinked(true)} />;
  if (session === undefined) return <div className="center muted">Loading…</div>;
  if (!session) return <Auth />;
  return <Shell key={`${session.user.id}-${rev}`} userId={session.user.id} />;
}

const Brand = () => <div className="brand"><span className="mark">MWA</span><span>Tri Coach</span></div>;

function Connect({ onDone }) {
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try { await connect(token); onDone(); } catch (err) { setMsg(err.message); }
    setBusy(false);
  }
  return (
    <div className="auth">
      <Brand />
      <form className="panel" onSubmit={submit}>
        <p className="eyebrow">Connect your data</p>
        <h1>Saved in GitHub</h1>
        <p className="small">Workouts and accounts are saved in <b>{PATH}</b> in your <b>{REPO}</b> repo. Each device needs a GitHub token once.</p>
        <ol className="small steps">
          <li>Open <a href={NEW_TOKEN_URL} target="_blank" rel="noreferrer">Create a GitHub token</a>.</li>
          <li>Repository access: <b>Only select repositories</b>, then pick <b>tri.coaching</b>.</li>
          <li>Permissions: <b>Contents</b> set to <b>Read and write</b>. Generate it, copy it, and paste it here.</li>
        </ol>
        <label>GitHub token<input type="password" value={token} onChange={e => setToken(e.target.value)} autoComplete="off" required /></label>
        {msg && <p className="err" role="status">{msg}</p>}
        <button className="btn red" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
        <p className="small muted">The token is kept in this browser only. Anyone can read the repo, so leave personal details out.</p>
      </form>
    </div>
  );
}

function Auth() {
  const [mode, setMode] = useState('in');
  const [f, setF] = useState({ email: '', password: '', full_name: '', role: 'athlete' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === 'in') {
        await q(db.auth.signInWithPassword({ email: f.email, password: f.password }));
      } else if (mode === 'up') {
        if (!f.full_name.trim()) throw new Error('Enter your name');
        await q(db.auth.signUp({
          email: f.email, password: f.password,
          options: { data: { full_name: f.full_name.trim(), role: f.role } },
        }));
      } else {
        await q(db.auth.resetPassword({ email: f.email, password: f.password }));
      }
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }

  return (
    <div className="auth">
      <Brand />
      <form className="panel" onSubmit={submit}>
        <p className="eyebrow">{mode === 'up' ? 'Create account' : mode === 'in' ? 'Sign in' : 'Reset password'}</p>
        <h1>Train smarter. Race harder.</h1>
        {mode === 'up' && <>
          <label>Name<input value={f.full_name} onChange={set('full_name')} autoComplete="name" required /></label>
          <div className="row between">
            <span className="small muted">I am a</span>
            <div className="seg" role="radiogroup" aria-label="Account type">
              {['athlete', 'coach'].map(r => (
                <label key={r} className={f.role === r ? 'on' : ''}>
                  <input type="radio" name="role" value={r} checked={f.role === r} onChange={set('role')} />{r[0].toUpperCase() + r.slice(1)}
                </label>
              ))}
            </div>
          </div>
        </>}
        <label>Username<input value={f.email} onChange={set('email')} autoComplete="username" autoCapitalize="none" autoCorrect="off" required /></label>
        <label>{mode === 'reset' ? 'New password' : 'Password'}<input type="password" value={f.password} onChange={set('password')} minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required /></label>
        {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
        <button className="btn red" disabled={busy}>{busy ? 'Please wait…' : mode === 'up' ? 'Create account' : mode === 'in' ? 'Sign in' : 'Set new password'}</button>
        <div className="row between">
          {mode !== 'in' && <button type="button" className="link" onClick={() => setMode('in')}>Have an account? Sign in</button>}
          {mode !== 'up' && <button type="button" className="link" onClick={() => setMode('up')}>Create an account</button>}
          {mode === 'in' && <button type="button" className="link" onClick={() => setMode('reset')}>Forgot password</button>}
        </div>
        <p className="small muted">Accounts and workouts are saved in your GitHub repo, which anyone can read.</p>
      </form>
    </div>
  );
}

const TABS = [['calendar', 'Calendar'], ['dashboard', 'Fitness'], ['library', 'Library'], ['athletes', 'Athletes'], ['settings', 'Settings']];

function Shell({ userId }) {
  const [me, setMe] = useState(null);
  const [people, setPeople] = useState([]); // athletes a coach can see, including self
  const [athleteId, setAthleteId] = useState(userId);
  const [tab, setTab] = useState(location.hash.slice(1) || 'calendar');
  const [err, setErr] = useState(null);

  const load = useCallback(async () => {
    try {
      const profiles = await q(db.from('profiles').select('*'));
      const links = await q(db.from('coach_athletes').select('*'));
      const mine = profiles.find(p => p.id === userId);
      setMe(mine);
      const athleteIds = new Set(links.filter(l => l.coach_id === userId).map(l => l.athlete_id));
      setPeople([mine, ...profiles.filter(p => athleteIds.has(p.id))].filter(Boolean));
    } catch (e) { setErr(e.message); }
  }, [userId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { location.hash = tab; }, [tab]);
  useEffect(() => {
    const on = () => setTab(location.hash.slice(1) || 'calendar');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  if (err) return <div className="center err">{err}</div>;
  if (!me) return <div className="center muted">Loading…</div>;
  const isCoach = me.role === 'coach';
  const athlete = people.find(p => p.id === athleteId) || me;
  const tabs = TABS.filter(([k]) => k !== 'athletes' || isCoach);

  return (
    <div className="app">
      <header className="nav">
        <Brand />
        <nav>
          {tabs.map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} aria-current={tab === k ? 'page' : undefined}>{label}</button>
          ))}
        </nav>
        {isCoach && people.length > 1 && (
          <label className="picker">
            <span className="sr">Athlete</span>
            <select value={athlete.id} onChange={e => setAthleteId(e.target.value)}>
              {people.map(p => <option key={p.id} value={p.id}>{p.id === userId ? `${p.full_name} (me)` : p.full_name}</option>)}
            </select>
          </label>
        )}
      </header>
      <main>
        {tab === 'calendar' && <Calendar me={me} athlete={athlete} />}
        {tab === 'dashboard' && <Dashboard athlete={athlete} />}
        {tab === 'library' && <Library me={me} athlete={athlete} />}
        {tab === 'athletes' && isCoach && <Athletes me={me} people={people} reload={load}
          open={id => { setAthleteId(id); setTab('calendar'); }} />}
        {tab === 'settings' && <Settings me={me} athlete={athlete} reload={load} />}
      </main>
    </div>
  );
}
