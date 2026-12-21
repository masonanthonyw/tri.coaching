import { useEffect, useRef, useState } from 'react';
import { db, q, exportData, importData } from './db.js';
import * as D from './dates.js';
import { Toast, ask } from './ui.jsx';
import { parsePace, fmtDuration, POWER_ZONES, HR_ZONES } from './metrics.js';

const mmss = s => (s ? fmtDuration(s) : '');

export default function Settings({ me, athlete, reload }) {
  const self = athlete.id === me.id;
  const [msg, setMsg] = useState(null);
  const [coaches, setCoaches] = useState([]);

  const loadCoaches = () => {
    if (!self) return;
    q(db.from('coach_athletes').select('coach_id, coach:profiles!coach_athletes_coach_id_fkey(full_name)').eq('athlete_id', me.id))
      .then(setCoaches).catch(() => {});
  };
  useEffect(loadCoaches, [self, me.id]);

  async function save(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const num = k => (f[k] ? Math.round(+f[k]) : null);
    const row = {
      full_name: f.full_name.trim(), ftp: num('ftp'), run_ftp: num('run_ftp'), lthr: num('lthr'), max_hr: num('max_hr'),
      run_threshold_pace: f.run_threshold_pace ? parsePace(f.run_threshold_pace) : null,
      swim_css: f.swim_css ? parsePace(f.swim_css) : null,
    };
    try { await q(db.from('profiles').update(row).eq('id', athlete.id)); setMsg({ ok: true, text: 'Settings saved.' }); reload(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function join(e) {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim();
    try { await q(db.rpc('accept_invite', { invite_code: code })); setMsg({ ok: true, text: 'You joined your coach.' }); e.target.reset(); loadCoaches(); reload(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function leave(coachId) {
    if (!await ask('Stop sharing your training with this coach?', 'Stop sharing')) return;
    try { await q(db.from('coach_athletes').delete().eq('coach_id', coachId).eq('athlete_id', me.id)); setCoaches(coaches.filter(c => c.coach_id !== coachId)); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }

  return (
    <section className="settings stack">
      <div className="toolbar"><h1>{self ? 'Settings' : `${athlete.full_name}: thresholds`}</h1>
        {self && <button className="btn" onClick={() => { location.hash = 'home'; db.auth.signOut(); }}>Sign out</button>}</div>
      <Toast msg={msg} onDone={() => setMsg(null)} />

      <form className="panel stack" onSubmit={save} key={athlete.id}>
        <h2>Profile and thresholds</h2>
        <label>Name<input name="full_name" defaultValue={athlete.full_name} required /></label>
        <div className="grid3">
          <label>Bike FTP (W)<input name="ftp" type="number" min="0" defaultValue={athlete.ftp ?? ''} /></label>
          <label>Run threshold power (W)<input name="run_ftp" type="number" min="0" defaultValue={athlete.run_ftp ?? ''} /></label>
          <label>Run threshold pace (min:sec /mi)<input name="run_threshold_pace" placeholder="6:30" pattern="\d{1,2}:\d{2}" defaultValue={mmss(athlete.run_threshold_pace)} /></label>
          <label>Swim CSS (min:sec /100yd)<input name="swim_css" placeholder="1:30" pattern="\d{1,2}:\d{2}" defaultValue={mmss(athlete.swim_css)} /></label>
          <label>Threshold HR (LTHR)<input name="lthr" type="number" min="0" defaultValue={athlete.lthr ?? ''} /></label>
          <label>Max HR<input name="max_hr" type="number" min="0" defaultValue={athlete.max_hr ?? ''} /></label>
        </div>
        <div><button className="btn red">Save</button></div>
      </form>

      {(athlete.ftp > 0 || athlete.lthr > 0) && <div className="grid2">
        {athlete.ftp > 0 && <Zones title="Bike power zones" zones={POWER_ZONES} base={athlete.ftp} unit="W" />}
        {athlete.lthr > 0 && <Zones title="Heart rate zones" zones={HR_ZONES} base={athlete.lthr} unit="bpm" />}
      </div>}

      {self && me.role === 'athlete' && (
        <div className="panel stack">
          <h2>Join a coach</h2>
          <form className="row gap" onSubmit={join}>
            <input name="code" aria-label="Invite code" placeholder="Invite code" className="grow" style={{ width: 'auto' }} autoCapitalize="characters" autoComplete="off" required />
            <button className="btn ink">Join</button>
          </form>
          {coaches.map(c => (
            <div key={c.coach_id} className="row between"><span>Coached by <b>{c.coach?.full_name}</b></span>
              <button className="link" onClick={() => leave(c.coach_id)}>Leave</button></div>
          ))}
        </div>
      )}

      {self && <Backup setMsg={setMsg} />}

      {self && (
        <div className="panel stack">
          <h2>Getting your workouts in</h2>
          <p>Upload .FIT, .GPX or .TCX files from the Calendar. On Garmin Connect, open an activity, tap the gear menu, then Export Original. Wahoo, Zwift and Strava can all export files too. Automatic Garmin sync is coming.</p>
        </div>
      )}
    </section>
  );
}

// A copy to keep, and a way back from a mistake.
function Backup({ setMsg }) {
  const file = useRef();
  async function download() {
    try {
      const url = URL.createObjectURL(new Blob([await exportData()], { type: 'application/json' }));
      Object.assign(document.createElement('a'), { href: url, download: `tri-coach-backup-${D.today()}.json` }).click();
      URL.revokeObjectURL(url);
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function restore(e) {
    const picked = e.target.files[0];
    e.target.value = '';
    if (!picked || !await ask('Replace all the app data with this backup? This changes it for every account.', 'Replace data')) return;
    try { await importData(await picked.text()); location.reload(); }
    catch (err) { setMsg({ ok: false, text: err.message }); }
  }
  return (
    <div className="panel stack">
      <h2>Data</h2>
      <p>Everything is saved online in your free Firebase database, and a copy goes into data/db.json in your GitHub repo every day.</p>
      <div className="row gap">
        <button className="btn ink" onClick={download}>Download backup</button>
        <button className="btn" onClick={() => file.current.click()}>Restore backup</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={restore} />
      </div>
    </div>
  );
}

function Zones({ title, zones, base, unit }) {
  return (
    <div className="panel">
      <h2>{title}</h2>
      <table className="zones"><tbody>{zones.map(([n, lo, hi], i) => (
        <tr key={n}><td>{n}</td><td>{Math.round(base * lo / 100)}{i < zones.length - 1 ? `–${Math.round(base * hi / 100)}` : '+'} {unit}</td></tr>
      ))}</tbody></table>
    </div>
  );
}
