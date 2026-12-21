import { useEffect, useState, useCallback, useRef } from 'react';
import { db, q } from './db.js';
import { Icon } from './icons.jsx';

// No close on backdrop tap: a stray tap shouldn't throw away a half-built workout.
// header replaces the plain title; footer gets a bar pinned to the bottom; size is 'sm', or 'xl' for the workout editor.
export function Modal({ title, header, onClose, actions, footer, size, children }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal${size ? ` ${size}` : ''}`} onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="modal-head">
        {header || <h2>{title}</h2>}
        {actions}
        <button className="icon-btn" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </dialog>
  );
}

// Coach and athlete talk on a workout or an activity.
export function Comments({ me, athleteId, workoutId, activityId }) {
  const [list, setList] = useState([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);
  const load = useCallback(async () => {
    let query = db.from('comments').select('*, author:profiles!comments_author_id_fkey(full_name)').order('created_at');
    query = workoutId ? query.eq('workout_id', workoutId) : query.eq('activity_id', activityId);
    setList(await q(query));
  }, [workoutId, activityId]);
  useEffect(() => { load().catch(e => setErr(e.message)); }, [load]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      await q(db.from('comments').insert({ athlete_id: athleteId, workout_id: workoutId || null, activity_id: activityId || null, body: text.trim() }));
      setText(''); load();
    } catch (e) { setErr(e.message); }
  }
  return (
    <div className="comments">
      {list.map(c => (
        <div key={c.id} className="comment">
          <b>{c.author_id === me.id ? 'You' : c.author?.full_name}</b>
          <small>{new Date(c.created_at).toLocaleString()}</small>
          <p>{c.body}</p>
        </div>
      ))}
      <form onSubmit={send} className="row gap">
        <input aria-label="Write a comment" placeholder="Write a comment" value={text} onChange={e => setText(e.target.value)} maxLength={4000} />
        <button className="btn ink sm">Send</button>
      </form>
      {err && <p className="err">{err}</p>}
    </div>
  );
}
