import { useEffect, useState, useCallback } from 'react';
import { supabase, q } from './supabase.js';

// No look-alike characters (0/O, 1/I) so codes are easy to read out.
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

export default function Athletes({ me, people, reload, open }) {
  const [invites, setInvites] = useState([]);
  const [err, setErr] = useState(null);
  const athletes = people.filter(p => p.id !== me.id);

  const load = useCallback(() => q(supabase.from('invites').select('*').is('used_by', null).order('created_at'))
    .then(setInvites).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function create() {
    await q(supabase.from('invites').insert({ code: newCode(), coach_id: me.id })).catch(e => setErr(e.message));
    load();
  }
  async function revoke(code) {
    await q(supabase.from('invites').delete().eq('code', code)).catch(e => setErr(e.message));
    load();
  }
  async function removeAthlete(p) {
    if (!confirm(`Remove ${p.full_name} from your athletes? Their data stays in their own account.`)) return;
    await q(supabase.from('coach_athletes').delete().eq('coach_id', me.id).eq('athlete_id', p.id)).catch(e => setErr(e.message));
    reload();
  }

  return (
    <section>
      <div className="toolbar"><h1>Athletes</h1><button className="btn red sm" onClick={create}>New invite code</button></div>
      {err && <p className="err">{err}</p>}
      {invites.length > 0 && (
        <div className="panel">
          <p className="eyebrow">Open invite codes</p>
          <p className="muted">Send a code to an athlete. They create an account, open Settings and enter it under "Join a coach". Each code works once.</p>
          {invites.map(i => (
            <div key={i.code} className="row between invite">
              <code>{i.code}</code>
              <button className="link" onClick={() => revoke(i.code)}>Revoke</button>
            </div>
          ))}
        </div>
      )}
      {athletes.length === 0 ? <p className="muted">No athletes yet. Create an invite code to add one.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Athlete</th><th>FTP</th><th>Run threshold</th><th>CSS</th><th>LTHR</th><th /></tr></thead>
          <tbody>{athletes.map(p => (
            <tr key={p.id}>
              <td><b>{p.full_name || 'Unnamed'}</b></td>
              <td>{p.ftp ? `${p.ftp} W` : '—'}</td>
              <td>{p.run_threshold_pace ? `${Math.floor(p.run_threshold_pace / 60)}:${String(p.run_threshold_pace % 60).padStart(2, '0')} /mi` : '—'}</td>
              <td>{p.swim_css ? `${Math.floor(p.swim_css / 60)}:${String(p.swim_css % 60).padStart(2, '0')} /100yd` : '—'}</td>
              <td>{p.lthr || '—'}</td>
              <td className="row gap"><button className="btn ink sm" onClick={() => open(p.id)}>Calendar</button>
                <button className="link" onClick={() => removeAthlete(p)}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
