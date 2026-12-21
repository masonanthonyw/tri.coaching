import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  // A second Escape closes a dialog without asking. Put it back, or the app would think it's still open.
  const closed = () => { if (ref.current && !ref.current.open) { ref.current.showModal(); onClose(); } };
  return (
    <dialog ref={ref} className={`modal${size ? ` ${size}` : ''}`} onClose={closed} onCancel={e => { e.preventDefault(); onClose(); }}>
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

// A yes or no question in the app's own window. Resolves to true only on yes.
export const ask = (text, yes = 'Delete') => new Promise(done => {
  const d = document.createElement('dialog');
  d.className = 'modal ask';
  d.setAttribute('aria-label', text);
  d.innerHTML = '<form method="dialog"><p></p><div><button class="btn" value="">Cancel</button><button class="btn red" value="yes"></button></div></form>';
  d.querySelector('p').textContent = text;
  d.querySelector('.red').textContent = yes;
  d.onclose = () => { d.remove(); done(d.returnValue === 'yes'); };
  document.body.append(d);
  d.showModal();
});

export function DateModal({ title, action, value, onPick, onClose }) {
  return (
    <Modal size="sm" title={title} onClose={onClose}>
      <form className="row gap" onSubmit={e => { e.preventDefault(); onPick(new FormData(e.target).get('date')); onClose(); }}>
        <input className="grow" style={{ width: 'auto' }} type="date" name="date" aria-label="Date" defaultValue={value} required />
        <button className="btn red">{action}</button>
      </form>
    </Modal>
  );
}

// msg is { ok, text } or null. A popover, so it shows even over an open window, and it goes away on its own because that window blocks taps outside it.
export function Toast({ msg, onDone }) {
  const ref = useRef();
  useEffect(() => {
    if (!msg) return;
    if (!ref.current.matches(':popover-open')) ref.current.showPopover();
    const id = setTimeout(onDone, msg.ok ? 4000 : 9000);
    return () => clearTimeout(id);
  }, [msg?.text]);
  return msg && <div ref={ref} popover="manual" className="toast" role={msg.ok ? 'status' : 'alert'}><Icon name={msg.ok ? 'check' : 'alert'} />{msg.text}</div>;
}

export const Loading = () => <p className="loading" role="status">Loading…</p>;
export const Failed = ({ children, retry }) => <div className="empty" role="alert"><p>{children}</p><button className="btn" onClick={retry}><Icon name="refresh" size={16} />Try again</button></div>;

// An element's width as it changes, so a chart can be drawn at its real size and keep its text readable on a phone.
export function useWidth(start) {
  const ref = useRef(), [w, setW] = useState(start);
  useLayoutEffect(() => {
    const see = new ResizeObserver(([e]) => e.contentRect.width && setW(Math.round(e.contentRect.width)));
    see.observe(ref.current);
    return () => see.disconnect();
  }, []);
  return [ref, w];
}

// Keeps the selected tab in sight when a row of tabs is wider than the screen.
export function useTabRow(tab) {
  const ref = useRef();
  useEffect(() => {
    const row = ref.current, on = row?.querySelector('.on');
    if (on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [tab]);
  return ref;
}

// Coach and athlete talk on a workout or an activity.
export function Comments({ me, athleteId, workoutId, activityId }) {
  const [list, setList] = useState([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    let query = db.from('comments').select('*, author:profiles!comments_author_id_fkey(full_name)').order('created_at');
    query = workoutId ? query.eq('workout_id', workoutId) : query.eq('activity_id', activityId);
    setList(await q(query));
  }, [workoutId, activityId]);
  useEffect(() => { load().catch(e => setErr(e.message)); }, [load]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setErr(null);
    try {
      await q(db.from('comments').insert({ athlete_id: athleteId, workout_id: workoutId || null, activity_id: activityId || null, body: text.trim() }));
      setText(''); await load();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <div className="comments">
      {list.map(c => (
        <div key={c.id} className="comment">
          <b>{c.author_id === me.id ? 'You' : c.author?.full_name}</b>
          <small>{new Date(c.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small>
          <p>{c.body}</p>
        </div>
      ))}
      <form onSubmit={send} className="row gap">
        <input aria-label="Write a comment" placeholder="Write a comment" value={text} onChange={e => setText(e.target.value)} maxLength={4000} />
        <button className="btn ink" disabled={busy || !text.trim()}>Send</button>
      </form>
      {err && <p className="err">{err}</p>}
    </div>
  );
}
