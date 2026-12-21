import { useEffect, useState, useCallback } from 'react';
import { db, q } from './db.js';
import { fmtDuration, fmtDistance } from './metrics.js';
import templates from './templates.json';
import WorkoutModal, { SPORTS } from './WorkoutModal.jsx';
import { WorkoutGraph } from './StepEditor.jsx';
import { Icon } from './icons.jsx';
import { DateModal, Toast } from './ui.jsx';
import * as D from './dates.js';

const cap = s => s[0].toUpperCase() + s.slice(1);
const BUILTIN = templates.map((t, i) => ({ ...t, id: `b${i}`, builtin: true }));

// A saved workout as a small card: title, sport, planned totals and its profile.
function LibraryCard({ item, athlete, on, onClick, onDragStart }) {
  const d = item.data, Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`lib-card ${item.sport}${on ? ' on' : ''}`} onClick={onClick} draggable={!!onDragStart} onDragStart={onDragStart}>
      <span className="lib-title">{item.title}</span>
      <span className="lib-read">
        <Icon name={item.sport} size={16} />
        <b>{d.planned_duration_min ? fmtDuration(d.planned_duration_min * 60) : '--:--'}</b>
        {d.planned_distance_m ? <b>{fmtDistance(item.sport === 'brick' ? 'bike' : item.sport, d.planned_distance_m)}</b> : null}
        <b>{d.planned_tss ?? '--'} <small>TSS</small></b>
      </span>
      {d.steps?.length > 0 && <WorkoutGraph items={d.steps} sport={item.sport} athlete={athlete} />}
      {d.exercises?.length > 0 && <span className="lib-sub">{d.exercises.map(x => x.name).join(', ')}</span>}
    </Tag>
  );
}

// Side drawer on the calendar, like TrainingPeaks' Workout Library: tap one then a day, or drag it onto a day.
export function LibraryPanel({ athlete, picked, onPick, onClose }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [shut, setShut] = useState({});
  useEffect(() => { q(db.from('library').select('*').order('title')).then(setItems).catch(() => {}); }, []);
  const match = t => !search || t.title.toLowerCase().includes(search.toLowerCase());
  const folders = [['My library', items.filter(match)], ['Built-in', BUILTIN.filter(match)]];
  return (
    <aside className="lib-panel">
      <div className="row between"><h2>Workout library</h2><button title="Close library" className="icon-btn" aria-label="Close library" onClick={onClose}><Icon name="close" /></button></div>
      <input type="search" placeholder="Search" aria-label="Search the library" value={search} onChange={e => setSearch(e.target.value)} />
      {folders.map(([name, list]) => (
        <div key={name} className="folder">
          <button className="folder-head" aria-expanded={!shut[name]} onClick={() => setShut({ ...shut, [name]: !shut[name] })}>
            <Icon name={shut[name] ? 'right' : 'down'} size={14} />{name} <span className="muted">({list.length})</span>
          </button>
          {!shut[name] && list.map(t => (
            <LibraryCard key={t.id} item={t} athlete={athlete} on={picked?.id === t.id}
              onClick={() => onPick(picked?.id === t.id ? null : t)}
              onDragStart={e => { onPick(t); e.dataTransfer.setData('text/plain', `lib:${t.id}`); }} />
          ))}
          {!shut[name] && !list.length && <p className="small muted" style={{ padding: '4px 8px' }}>{name === 'My library' ? 'Open a workout and press Save to library.' : 'No matches.'}</p>}
        </div>
      ))}
    </aside>
  );
}

// Saved workouts to reuse: build once, drop onto any athlete's calendar.
export default function Library({ me, athlete }) {
  const [items, setItems] = useState([]);
  const [sport, setSport] = useState('');
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const [dating, setDating] = useState(null); // workout waiting for a date
  const load = useCallback(() => q(db.from('library').select('*').order('title')).then(setItems).catch(e => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => { load(); }, [load]);

  const all = [...items, ...BUILTIN].filter(t => !sport || t.sport === sport);

  async function schedule(t, date) {
    await q(db.from('workouts').insert({ ...structuredClone(t.data), athlete_id: athlete.id, date, created_by: me.id }))
      .then(() => setMsg({ ok: true, text: `${t.title} is on ${athlete.id === me.id ? 'your' : `${athlete.full_name}'s`} calendar for ${D.label(date)}.` })).catch(e => setMsg({ ok: false, text: e.message }));
  }

  return (
    <section>
      <div className="toolbar">
        <div><h1>Workout library</h1><p className="sub">Build a workout once, then add it to any calendar. On the calendar, open the library from the left edge and drag workouts onto days.</p></div>
        <div className="row gap">
          <select aria-label="Filter by sport" value={sport} onChange={e => setSport(e.target.value)} style={{ width: 150 }}>
            <option value="">All sports</option>{SPORTS.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
          <button className="btn red" onClick={() => setEdit({ item: {}, workout: { sport: sport || 'bike', steps: [], exercises: [] } })}>New library workout</button>
        </div>
      </div>
      {!all.length && <p className="empty">No {sport} workouts saved yet. Press New library workout to build one.</p>}
      <div className="lib-grid">
        {all.map(t => (
          <div key={t.id} className="lib-item">
            <LibraryCard item={t} athlete={athlete} />
            <div className="row gap">
              <button className="btn sm ink" onClick={() => setDating(t)}>Add to calendar</button>
              {t.builtin ? <span className="focus-tag">Built-in</span> : <button className="btn sm" onClick={() => setEdit({ item: t, workout: { ...t.data } })}>Edit</button>}
            </div>
          </div>
        ))}
      </div>
      {dating && <DateModal title={dating.title} action="Add to calendar" value={D.today()} onPick={date => schedule(dating, date)} onClose={() => setDating(null)} />}
      <Toast msg={msg} onDone={() => setMsg(null)} />
      {edit && <WorkoutModal me={me} athlete={athlete} workout={edit.workout} libraryItem={edit.item} onClose={() => setEdit(null)} onSaved={load} />}
    </section>
  );
}
