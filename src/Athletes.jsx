import { useEffect, useState, useCallback } from 'react';
import { db, q } from './db.js';
import { fmtDuration } from './metrics.js';
import { Toast, ask } from './ui.jsx';

// No look-alike characters (0/O, 1/I) so codes are easy to read out.
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

export default function Athletes({ me, people, reload, open }) {
  const [invites, setInvites] = useState([]);
  const [err, setErr] = useState(null);
  const athletes = people.filter(p => p.id !== me.id);

  const load = useCallback(() => q(db.from('invites').select('*').is('used_by', null).order('created_at'))
    .then(setInvites).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function create() {
    await q(db.from('invites').insert({ code: newCode(), coach_id: me.id })).catch(e => setErr(e.message));
    load();
  }
  async function revoke(code) {
    await q(db.from('invites').delete().eq('code', code)).catch(e => setErr(e.message));
    load();
  }
  async function removeAthlete(p) {
    if (!await ask(`Remove ${p.full_name} from your athletes? Their data stays in their own account.`, 'Remove')) return;
    await q(db.from('coach_athletes').delete().eq('coach_id', me.id).eq('athlete_id', p.id)).catch(e => setErr(e.message));
    reload();
  }

  return (
    <section className="stack">
      <div className="toolbar"><h1>Athletes</h1><button className="btn red" onClick={create}>New invite code</button></div>
      <Toast msg={err && { text: err }} onDone={() => setErr(null)} />
      {invites.length > 0 && (
        <div className="panel">
          <h2>Open invite codes</h2>
          <p className="muted invite-how">Send a code to an athlete. They create an account, open Settings and enter it under "Join a coach". Each code works once.</p>
          {invites.map(i => (
            <div key={i.code} className="row between invite">
              <code>{i.code}</code>
              <button className="link" onClick={() => revoke(i.code)}>Revoke</button>
            </div>
          ))}
        </div>
      )}
      {athletes.length === 0 ? <p className="empty">No athletes yet. Create an invite code to add one.</p> : (
        <div className="table-wrap athletes"><table>
          <thead><tr><th>Athlete</th><th>FTP</th><th>Run threshold</th><th>CSS</th><th>LTHR</th><th aria-label="Actions" /></tr></thead>
          <tbody>{athletes.map(p => (
            <tr key={p.id}>
              <td><b>{p.full_name || 'Unnamed'}</b></td>
              <td data-k="FTP">{p.ftp ? `${p.ftp} W` : '—'}</td>
              <td data-k="Run threshold">{p.run_threshold_pace ? `${fmtDuration(p.run_threshold_pace)} /mi` : '—'}</td>
              <td data-k="CSS">{p.swim_css ? `${fmtDuration(p.swim_css)} /100yd` : '—'}</td>
              <td data-k="LTHR">{p.lthr || '—'}</td>
              <td><div className="row gap-lg end"><button className="btn ink sm" onClick={() => open(p.id)}>Calendar</button>
                <button className="link" onClick={() => removeAthlete(p)}>Remove</button></div></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
