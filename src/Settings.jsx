import { useEffect, useState } from 'react';
import { db, q, exportData, importData, disconnect } from './db.js';
import { FILE_URL, PATH } from './github.js';
import { parsePace, fmtDuration, POWER_ZONES, HR_ZONES } from './metrics.js';

const mmss = s => (s ? fmtDuration(s) : '');

export default function Settings({ me, athlete, reload }) {
  const self = athlete.id === me.id;
  const [msg, setMsg] = useState(null);
  const [coaches, setCoaches] = useState([]);

  useEffect(() => {
    if (!self) return;
    q(db.from('coach_athletes').select('coach_id, coach:profiles!coach_athletes_coach_id_fkey(full_name)').eq('athlete_id', me.id))
      .then(setCoaches).catch(() => {});
  }, [self, me.id]);

  async function save(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const num = k => (f[k] ? Math.round(+f[k]) : null);
    const row = {
      full_name: f.full_name.trim(), ftp: num('ftp'), run_ftp: num('run_ftp'), lthr: num('lthr'), max_hr: num('max_hr'),
      run_threshold_pace: f.run_threshold_pace ? parsePace(f.run_threshold_pace) : null,
      swim_css: f.swim_css ? parsePace(f.swim_css) : null,
    };
    try { await q(db.from('profiles').update(row).eq('id', athlete.id)); setMsg({ ok: true, text: 'Saved' }); reload(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function join(e) {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim();
    try { await q(db.rpc('accept_invite', { invite_code: code })); setMsg({ ok: true, text: 'You joined your coach.' }); e.target.reset(); reload(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  }
  async function leave(coachId) {
    if (!confirm('Stop sharing your training with this coach?')) return;
    await q(db.from('coach_athletes').delete().eq('coach_id', coachId).eq('athlete_id', me.id));
    setCoaches(coaches.filter(c => c.coach_id !== coachId));
  }

  return (
    <section>
      <div className="toolbar"><h1>{self ? 'Settings' : `${athlete.full_name}: thresholds`}</h1>
        {self && <button className="btn ghost sm" onClick={() => db.auth.signOut()}>Sign out</button>}</div>
      {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}

      <form className="panel stack" onSubmit={save} key={athlete.id}>
        <p className="eyebrow">Profile and thresholds</p>
        <label>Name<input name="full_name" defaultValue={athlete.full_name} required /></label>
        <div className="grid3">
          <label>Bike FTP (W)<input name="ftp" type="number" min="0" defaultValue={athlete.ftp ?? ''} /></label>
          <label>Run threshold power (W)<input name="run_ftp" type="number" min="0" defaultValue={athlete.run_ftp ?? ''} /></label>
          <label>Run threshold pace (min:sec /mi)<input name="run_threshold_pace" placeholder="6:30" pattern="\d{1,2}:\d{2}" defaultValue={mmss(athlete.run_threshold_pace)} /></label>
          <label>Swim CSS (min:sec /100yd)<input name="swim_css" placeholder="1:30" pattern="\d{1,2}:\d{2}" defaultValue={mmss(athlete.swim_css)} /></label>
          <label>Threshold HR (LTHR)<input name="lthr" type="number" min="0" defaultValue={athlete.lthr ?? ''} /></label>
          <label>Max HR<input name="max_hr" type="number" min="0" defaultValue={athlete.max_hr ?? ''} /></label>
        </div>
        <button className="btn red">Save</button>
      </form>

      <div className="grid2">
        {athlete.ftp > 0 && <Zones title="Bike power zones" zones={POWER_ZONES} base={athlete.ftp} unit="W" />}
        {athlete.lthr > 0 && <Zones title="Heart rate zones" zones={HR_ZONES} base={athlete.lthr} unit="bpm" />}
      </div>

      {self && me.role === 'athlete' && (
        <div className="panel stack">
          <p className="eyebrow">Join a coach</p>
          <form className="row gap" onSubmit={join}>
            <input name="code" aria-label="Invite code" placeholder="Invite code" required />
            <button className="btn ink sm">Join</button>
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
          <p className="eyebrow">Getting your workouts in</p>
          <p>Upload .FIT, .GPX or .TCX files from the Calendar. On Garmin Connect, open an activity, tap the gear menu, then Export Original. Wahoo, Zwift and Strava can all export files too. Automatic Garmin sync is coming.</p>
        </div>
      )}
    </section>
  );
}

// On-device data can be lost if Safari's website data is cleared, so offer a backup file.
function Backup({ setMsg }) {
  async function download() {
    const url = URL.createObjectURL(new Blob([await exportData()], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `tri-coach-backup-${new Date().toISOString().slice(0, 10)}.json` });
    a.click(); URL.revokeObjectURL(url);
  }
  async function restore(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !confirm('Replace all the app data in GitHub with this backup?')) return;
    try { await importData(await file.text()); location.reload(); }
    catch (err) { setMsg({ ok: false, text: err.message }); }
  }
  return (
    <div className="panel stack">
      <p className="eyebrow">Data</p>
      <p>Everything is saved in <a href={FILE_URL} target="_blank" rel="noreferrer">{PATH}</a> in your GitHub repo, and every change is a commit, so its history is kept there too.</p>
      <div className="row gap">
        <button className="btn ink sm" onClick={download}>Download backup</button>
        <label className="btn ghost sm">Restore backup<input type="file" accept=".json,application/json" hidden onChange={restore} /></label>
        <button className="btn ghost sm" onClick={() => confirm('Remove the GitHub token from this device? You will need to paste it again.') && (disconnect(), location.reload())}>Disconnect this device</button>
      </div>
    </div>
  );
}

function Zones({ title, zones, base, unit }) {
  return (
    <div className="panel">
      <p className="eyebrow">{title}</p>
      <table><tbody>{zones.map(([n, lo, hi]) => (
        <tr key={n}><td>{n}</td><td>{Math.round(base * lo / 100)}–{Math.round(base * hi / 100)} {unit}</td></tr>
      ))}</tbody></table>
    </div>
  );
}
