import { Suspense, lazy, useEffect, useState, useCallback } from 'react';
import { db, q } from './db.js';
import Home from './Home.jsx';
import Calendar from './Calendar.jsx';
import Dashboard from './Dashboard.jsx';
import Athletes from './Athletes.jsx';
import Library from './Library.jsx';
import Settings from './Settings.jsx';
import { Failed, Loading, useTabRow } from './ui.jsx';

// The food and recipe lists are big, so Fuel loads when it's opened. A page left open through an update can ask for a file that's gone.
const Fuel = lazy(() => import('./Fuel.jsx').catch(() => ({
  default: () => <p className="empty">Fuel didn't load. <button className="link" onClick={() => location.reload()}>Reload the app</button></p>,
})));

export default function App() {
  const [session, setSession] = useState(undefined);
  const [athleteId, setAthleteId] = useState(null); // whose training a coach is looking at; kept here so a refresh doesn't switch it back
  const [rev, setRev] = useState(0); // bumps when another device changed the data, to reload every view
  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'refresh') setRev(r => r + 1); });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="center"><Loading /></div>;
  if (!session) return <Auth />;
  return <Shell key={`${session.user.id}-${rev}`} userId={session.user.id} athleteId={athleteId} setAthleteId={setAthleteId} />;
}

const Brand = () => <div className="brand"><span className="mark">MWA</span><span>Tri Coach</span></div>;

function Auth() {
  const [mode, setMode] = useState('in');
  const [f, setF] = useState({ email: '', password: '', full_name: '', role: 'athlete' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const go = m => { setMode(m); setMsg(null); };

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
    } catch (err) { setMsg(err.message); }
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
        {msg && <p className="err" role="alert">{msg}</p>}
        <button className="btn red" disabled={busy}>{busy ? 'Please wait…' : mode === 'up' ? 'Create account' : mode === 'in' ? 'Sign in' : 'Set new password'}</button>
        <div className="row between">
          {mode !== 'in' && <button type="button" className="link" onClick={() => go('in')}>Have an account? Sign in</button>}
          {mode !== 'up' && <button type="button" className="link" onClick={() => go('up')}>Create an account</button>}
          {mode === 'in' && <button type="button" className="link" onClick={() => go('reset')}>Forgot password</button>}
        </div>
        <p className="small muted">Accounts and workouts are saved online, so they're on every device. Anyone can read them, so keep personal details out.</p>
      </form>
    </div>
  );
}

const TABS = [['home', 'Home'], ['calendar', 'Calendar'], ['fuel', 'Fuel'], ['dashboard', 'Dashboard'], ['library', 'Library'], ['athletes', 'Athletes']];

function Shell({ userId, athleteId, setAthleteId }) {
  const [me, setMe] = useState(null);
  const [people, setPeople] = useState([]); // athletes a coach can see, including self
  const [tab, setTab] = useState(location.hash.slice(1) || 'home');
  const [err, setErr] = useState(null);

  const nav = useTabRow(tab + Boolean(me));

  const load = useCallback(async () => {
    setErr(null);
    try {
      const profiles = await q(db.from('profiles').select('*'));
      const links = await q(db.from('coach_athletes').select('*'));
      const mine = profiles.find(p => p.id === userId);
      if (!mine) return db.auth.signOut(); // the account is gone, so there is nothing to show
      setMe(mine);
      const athleteIds = new Set(links.filter(l => l.coach_id === userId).map(l => l.athlete_id));
      setPeople([mine, ...profiles.filter(p => athleteIds.has(p.id))]);
    } catch (e) { setErr(e.message); }
  }, [userId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { location.hash = tab; scrollTo(0, 0); }, [tab]);
  useEffect(() => {
    const on = () => setTab(location.hash.slice(1) || 'home');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  if (err && !me) return <div className="center"><Failed retry={load}>{err}</Failed></div>;
  if (!me) return <div className="center"><Loading /></div>;
  const isCoach = me.role === 'coach';
  const athlete = people.find(p => p.id === athleteId) || me;
  const tabs = TABS.filter(([k]) => k !== 'athletes' || isCoach);
  const page = tab === 'settings' || tabs.some(([k]) => k === tab) ? tab : 'home'; // an old or mistyped link

  return (
    <div className="app">
      <header className="nav">
        <Brand />
        <nav ref={nav} aria-label="Main">
          {tabs.map(([k, label]) => (
            <button key={k} className={page === k ? 'on' : ''} onClick={() => setTab(k)} aria-current={page === k ? 'page' : undefined}>{label}</button>
          ))}
        </nav>
        <div className="nav-right">
          {isCoach && people.length > 1 && (
            <select className="picker" aria-label="Athlete" value={athlete.id} onChange={e => setAthleteId(e.target.value)}>
              {people.map(p => <option key={p.id} value={p.id}>{p.id === userId ? `${p.full_name} (me)` : p.full_name}</option>)}
            </select>
          )}
          <button className={`me${page === 'settings' ? ' on' : ''}`} onClick={() => setTab('settings')} aria-label="Settings" title="Settings">
            <span className="avatar">{(me.full_name || '?').trim()[0]?.toUpperCase()}</span><span className="me-name">{me.full_name}</span>
          </button>
        </div>
      </header>
      <main className={page === 'calendar' ? 'full' : ''}>
        {page === 'home' && <Home me={me} athlete={athlete} goTo={setTab} />}
        {page === 'calendar' && <Calendar me={me} athlete={athlete} />}
        {page === 'fuel' && <Suspense fallback={<Loading />}><Fuel key={athlete.id} me={me} athlete={athlete} reload={load} /></Suspense>}
        {page === 'dashboard' && <Dashboard athlete={athlete} />}
        {page === 'library' && <Library me={me} athlete={athlete} />}
        {page === 'athletes' && isCoach && <Athletes me={me} people={people} reload={load}
          open={id => { setAthleteId(id); setTab('calendar'); }} />}
        {page === 'settings' && <Settings me={me} athlete={athlete} reload={load} />}
      </main>
    </div>
  );
}
