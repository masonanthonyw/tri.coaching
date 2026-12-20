import { useEffect, useState, useCallback } from 'react';
import { supabase, q } from './supabase.js';
import { fmtDuration } from './metrics.js';
import templates from './templates.json';
import WorkoutModal, { SPORTS } from './WorkoutModal.jsx';
import * as D from './dates.js';

const cap = s => s[0].toUpperCase() + s.slice(1);

// Saved workouts to reuse: build once, drop onto any athlete's calendar.
export default function Library({ me, athlete }) {
  const [items, setItems] = useState([]);
  const [sport, setSport] = useState('');
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => q(supabase.from('library').select('*').order('title')).then(setItems).catch(e => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => { load(); }, [load]);

  const all = [...templates.map((t, i) => ({ ...t, id: `b${i}`, builtin: true })), ...items].filter(t => !sport || t.sport === sport);

  async function schedule(t) {
    const date = prompt(`Put "${t.title}" on ${athlete.full_name}'s calendar on which date? (YYYY-MM-DD)`, D.today());
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    await q(supabase.from('workouts').insert({ ...structuredClone(t.data), athlete_id: athlete.id, date, created_by: me.id }))
      .then(() => setMsg({ ok: true, text: `Added to ${D.label(date)}.` })).catch(e => setMsg({ ok: false, text: e.message }));
  }

  return (
    <section>
      <div className="toolbar">
        <div><h1>Workout library</h1><p className="sub">Build a workout once, then add it to any calendar.</p></div>
        <div className="row gap">
          <select aria-label="Filter by sport" value={sport} onChange={e => setSport(e.target.value)} style={{ width: 150 }}>
            <option value="">All sports</option>{SPORTS.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
          <button className="btn red" onClick={() => setEdit({ item: {}, workout: { sport: sport || 'bike', steps: [], exercises: [] } })}>New library workout</button>
        </div>
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Workout</th><th>Sport</th><th>Time</th><th>TSS</th><th>Contents</th><th /></tr></thead>
          <tbody>{all.map(t => (
            <tr key={t.id}>
              <td><b>{t.title}</b>{t.builtin && <span className="focus-tag" style={{ marginLeft: 6 }}>Built-in</span>}</td>
              <td><span className={`row ${t.sport}`} style={{ gap: 6, flexWrap: 'nowrap' }}><i className="dot" />{cap(t.sport)}</span></td>
              <td>{t.data.planned_duration_min ? fmtDuration(t.data.planned_duration_min * 60) : '—'}</td>
              <td>{t.data.planned_tss ?? '—'}</td>
              <td className="wrap muted small">{t.data.exercises?.length ? t.data.exercises.map(x => x.name).join(', ') : t.data.steps?.length ? `${t.data.steps.length} blocks` : t.data.description}</td>
              <td><div className="row gap" style={{ flexWrap: 'nowrap' }}>
                <button className="btn sm ink" onClick={() => schedule(t)}>Add to calendar</button>
                {!t.builtin && <button className="btn sm" onClick={() => setEdit({ item: t, workout: { ...t.data } })}>Edit</button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {edit && <WorkoutModal me={me} athlete={athlete} workout={edit.workout} libraryItem={edit.item} onClose={() => setEdit(null)} onSaved={load} />}
    </section>
  );
}
