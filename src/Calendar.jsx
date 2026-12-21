import { useEffect, useLayoutEffect, useState, useCallback, useRef } from 'react';
import { db, q } from './db.js';
import { trainingLoad, compliance, fmtDuration, fmtDistance, fmtSpeedFor, pmc } from './metrics.js';
import * as D from './dates.js';
import { Modal } from './ui.jsx';
import { Icon } from './icons.jsx';
import { DatePick } from './fields.jsx';
import WorkoutModal, { SPORTS } from './WorkoutModal.jsx';
import ActivityModal from './ActivityModal.jsx';
import { LibraryPanel } from './Library.jsx';
import { FuelTag, useFuelDays } from './fuelui.jsx';

const cap = s => s[0].toUpperCase() + s.slice(1);
export const LIST = 'id, athlete_id, date, sport, title, duration_s, distance_m, tss, intensity, avg_hr, avg_power, np, avg_speed, source, rpe';
const ADD = 4; // weeks added when scrolling past either end

// Upload files, compute load with the athlete's thresholds, skip duplicates, and attach each to that day's plan.
export async function uploadFiles(files, athlete) {
  const { parseFile } = await import('./parse.js'); // the FIT decoder is large, so load it only when uploading
  const results = [];
  for (const file of files) {
    try {
      for (const a of await parseFile(file)) {
        if (a.start_time) {
          const dup = await q(db.from('activities').select('id').eq('athlete_id', athlete.id).eq('start_time', a.start_time));
          if (dup.length) { results.push(`${file.name}: already uploaded`); continue; }
        }
        const row = { ...a, ...trainingLoad(a, athlete), athlete_id: athlete.id, source: 'file' };
        const [saved] = await q(db.from('activities').insert(row).select('id, date, sport'));
        const open = await q(db.from('workouts').select('id, sport').eq('athlete_id', athlete.id)
          .eq('date', saved.date).is('activity_id', null));
        const match = open.find(w => w.sport === saved.sport) || open.find(w => w.sport === 'brick' && ['bike', 'run'].includes(saved.sport));
        if (match) await q(db.from('workouts').update({ activity_id: saved.id }).eq('id', match.id));
        results.push(`${file.name}: ${a.sport} ${fmtDuration(a.duration_s)}${match ? ', matched to plan' : ''}`);
      }
    } catch (e) { results.push(`${file.name}: ${e.message}`); }
  }
  return results;
}

// Fitness for every day of a range: completed TSS up to today, planned TSS after.
export function fitnessByDay(history, activities, workouts, from, to) {
  const t = D.today(), daily = {};
  for (const a of [...history, ...activities]) daily[a.date] = (daily[a.date] || 0) + (a.tss || 0);
  for (const w of workouts) if (w.date > t) daily[w.date] = (daily[w.date] || 0) + (+w.planned_tss || 0);
  return Object.fromEntries(pmc(daily, from, to).map(r => [r.date, r]));
}

// Continuous calendar like TrainingPeaks: weeks scroll forever both ways, with a summary column per week.
export default function Calendar({ me, athlete }) {
  const t = D.today();
  const [view, setView] = useState(null); // { from, weeks, data }, swapped in one go so rows never jump
  const [focus, setFocus] = useState(D.monday(t)); // week to scroll to once it renders
  const [month, setMonth] = useState(t.slice(0, 7));
  const [open, setOpen] = useState(null); // { kind: 'workout' | 'activity', item }
  const [adding, setAdding] = useState(null); // day the add menu is open for
  const [libOpen, setLibOpen] = useState(false);
  const [picked, setPicked] = useState(null); // library workout waiting for a day tap
  const [over, setOver] = useState(null); // day being dragged over
  const [status, setStatus] = useState(null);
  const fileRef = useRef(), scroller = useRef(), keepH = useRef(null), busy = useRef(false);

  const go = useCallback(async (from, weeks, opts = {}) => {
    const end = D.addDays(from, weeks * 7 - 1), hist = D.addDays(from, -120);
    const [workouts, activities, history] = await Promise.all([
      q(db.from('workouts').select('*').eq('athlete_id', athlete.id).gte('date', from).lte('date', end)),
      q(db.from('activities').select(LIST).eq('athlete_id', athlete.id).gte('date', from).lte('date', end)),
      q(db.from('activities').select('date, tss').eq('athlete_id', athlete.id).gte('date', hist).lt('date', from)),
    ]);
    if (opts.keep) keepH.current = scroller.current.scrollHeight;
    setView({ from, weeks, data: { workouts, activities, fit: fitnessByDay(history, activities, workouts, hist, end) } });
    if (opts.focus) setFocus(opts.focus);
  }, [athlete.id]);
  const reload = () => view && go(view.from, view.weeks).catch(e => setStatus([e.message]));
  useEffect(() => { go(D.addDays(D.monday(t), -7 * ADD), 3 * ADD).catch(e => setStatus([e.message])); }, [go]);

  // Keep the same weeks on screen after adding weeks above, then honour a pending scroll.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keepH.current != null) { el.scrollTop += el.scrollHeight - keepH.current; keepH.current = null; }
    if (focus) {
      const row = el.querySelector(`[data-week="${focus}"]`);
      if (row) { el.scrollTop = row.offsetTop - el.querySelector('.cal-dow').offsetHeight; setFocus(null); }
    }
  }, [view, focus]);

  // Add weeks when either end comes near.
  useEffect(() => {
    const root = scroller.current;
    if (!root || !view) return;
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (!e.isIntersecting || busy.current) return;
      busy.current = true;
      const top = e.target.dataset.edge === 'top';
      go(top ? D.addDays(view.from, -7 * ADD) : view.from, view.weeks + ADD, { keep: top }).finally(() => { busy.current = false; });
    }), { root, rootMargin: '400px 0px' });
    root.querySelectorAll('[data-edge]').forEach(n => io.observe(n));
    return () => io.disconnect();
  }, [view, go]);

  function onScroll() {
    const el = scroller.current;
    const top = el.scrollTop + 40;
    for (const row of el.querySelectorAll('[data-week]')) {
      if (row.offsetTop + row.offsetHeight > top) { const m = D.addDays(row.dataset.week, 3).slice(0, 7); if (m !== month) setMonth(m); return; }
    }
  }
  // Jump to a week: scroll if it's loaded, otherwise load weeks around it.
  function jump(day) {
    const wk = D.monday(day);
    const end = view && D.addDays(view.from, view.weeks * 7);
    if (view && wk >= view.from && wk < end) setFocus(wk);
    else go(D.addDays(wk, -7 * ADD), 3 * ADD, { focus: wk });
  }
  function step(n) {
    const el = scroller.current;
    const rows = [...el.querySelectorAll('[data-week]')];
    const i = rows.findIndex(r => r.offsetTop + r.offsetHeight > el.scrollTop + 40);
    const target = rows[Math.max(0, i + n)];
    if (target) jump(target.dataset.week);
  }

  async function onFiles(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    setStatus([`Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`]);
    setStatus(await uploadFiles(files, athlete));
    reload();
  }
  async function place(item, day) {
    setPicked(null);
    await q(db.from('workouts').insert({ ...structuredClone(item.data), athlete_id: athlete.id, date: day, created_by: me.id }))
      .then(reload).catch(e => setStatus([e.message]));
  }
  async function drop(e, day) {
    e.preventDefault(); setOver(null);
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    if (kind === 'move') await q(db.from('workouts').update({ date: day }).eq('id', id)).then(reload).catch(err => setStatus([err.message]));
    if (kind === 'lib' && picked?.id === id) place(picked, day);
  }
  const newWorkout = (day, sport) => setOpen({ kind: 'workout', item: { athlete_id: athlete.id, date: day, sport, steps: [], exercises: [] } });

  const weeks = view ? Array.from({ length: view.weeks }, (_, i) => D.addDays(view.from, i * 7)) : [];
  const { workouts = [], activities = [], fit = {} } = view?.data || {};
  const linked = new Set(workouts.map(w => w.activity_id).filter(Boolean));
  const actById = Object.fromEntries(activities.map(a => [a.id, a]));
  const fuel = useFuelDays(athlete, view);

  return (
    <section className="cal-page">
      <aside className="rail">
        <button className={libOpen ? 'on' : ''} aria-pressed={libOpen} onClick={() => setLibOpen(!libOpen)}><Icon name="library" size={20} />Workout library</button>
      </aside>
      {libOpen && <LibraryPanel athlete={athlete} picked={picked} onPick={setPicked} onClose={() => { setLibOpen(false); setPicked(null); }} />}

      <div className="cal-main">
        <div className="cal-bar">
          <DatePick type="month" value={month} label="Go to month" onChange={m => m && jump(`${m}-01`)}>
            {D.label(`${month}-01`, { month: 'long', year: 'numeric' })}
          </DatePick>
          <button className="pill" onClick={() => jump(t)}>Today</button>
          <button className="icon-btn" aria-label="Previous week" onClick={() => step(-1)}><Icon name="left" /></button>
          <button className="icon-btn" aria-label="Next week" onClick={() => step(1)}><Icon name="right" /></button>
          {athlete.id !== me.id && <span className="who">{athlete.full_name}</span>}
          <span className="grow" />
          <button className="icon-btn" aria-label="Upload files" title="Upload .fit, .gpx or .tcx files" onClick={() => fileRef.current.click()}><Icon name="upload" /></button>
          <button className="icon-btn" aria-label="Refresh" title="Refresh" onClick={reload}><Icon name="refresh" /></button>
          <input ref={fileRef} type="file" multiple accept=".fit,.gpx,.tcx" hidden onChange={onFiles} />
        </div>
        {picked && <div className="notice row between" role="status"><span>Tap a day to add <b>{picked.title}</b>, or drag it there.</span><button className="link" onClick={() => setPicked(null)}>Cancel</button></div>}
        {status && <div className="notice" role="status">{status.map((s, i) => <div key={i}>{s}</div>)}
          <div><button className="link" onClick={() => setStatus(null)}>Dismiss</button></div></div>}

        <div className="cal-scroll" ref={scroller} onScroll={onScroll}>
          <div className="cal-dow">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Summary'].map(d => <div key={d}>{d}</div>)}</div>
          {!view && <p className="muted" style={{ padding: 16 }}>Loading…</p>}
          <div data-edge="top" />
          {weeks.map(wk => {
            const days = Array.from({ length: 7 }, (_, i) => D.addDays(wk, i));
            const inWeek = x => x.date >= days[0] && x.date <= days[6];
            return (
              <div key={wk} className="week-row" data-week={wk}>
                {days.map(day => (
                  <div key={day} className={`day${day === t ? ' today' : ''}${day < t ? ' past' : ''}${over === day ? ' over' : ''}${picked ? ' picking' : ''}`}
                    onDragOver={e => { e.preventDefault(); setOver(day); }} onDragLeave={() => setOver(o => (o === day ? null : o))} onDrop={e => drop(e, day)}
                    onClick={e => { if (picked) place(picked, day); else if (e.target === e.currentTarget || e.target.classList.contains('day-body')) setAdding(day); }}>
                    <div className="day-head">
                      <span className="wd">{D.label(day, { weekday: 'short' })} </span>{day === t ? 'Today ' : ''}{D.label(day, day.endsWith('-01') ? { month: 'short', day: 'numeric', ...(day.endsWith('01-01') && { year: 'numeric' }) } : { day: 'numeric' })}
                      <FuelTag d={fuel[day]} />
                    </div>
                    <div className="day-body">
                      {workouts.filter(x => x.date === day).map(x => (
                        <PlannedChip key={x.id} w={x} act={actById[x.activity_id]} today={t} draggable
                          onClick={() => setOpen({ kind: 'workout', item: x })} />
                      ))}
                      {activities.filter(a => a.date === day && !linked.has(a.id)).map(a => (
                        <ActivityChip key={a.id} a={a} onClick={() => setOpen({ kind: 'activity', item: a })} />
                      ))}
                      <button className="day-add" aria-label={`Add to ${D.label(day)}`} onClick={() => setAdding(day)}><Icon name="plus" size={16} /></button>
                    </div>
                  </div>
                ))}
                <WeekSummary acts={activities.filter(inWeek)} plan={workouts.filter(inWeek)} fit={fit[days[6] > t ? t : days[6]]} future={days[0] > t} />
              </div>
            );
          })}
          <div data-edge="bottom" />
        </div>
      </div>

      {adding && <AddMenu date={adding} onClose={() => setAdding(null)}
        onPick={s => { setAdding(null); newWorkout(adding, s); }}
        onLibrary={() => { setAdding(null); setLibOpen(true); }}
        onUpload={() => { setAdding(null); fileRef.current.click(); }} />}
      {open?.kind === 'workout' && <WorkoutModal me={me} athlete={athlete} workout={open.item} fit={fit[open.item.date]}
        onClose={() => setOpen(null)} onSaved={reload}
        onOpenActivity={a => setOpen({ kind: 'activity', item: a })} />}
      {open?.kind === 'activity' && <ActivityModal me={me} athlete={athlete} activityId={open.item.id}
        onClose={() => setOpen(null)} onSaved={reload} />}
    </section>
  );
}

// The menu behind a day's +: pick a sport, pull from the library, or upload a file.
export function AddMenu({ date, onPick, onLibrary, onUpload, onClose }) {
  return (
    <Modal size="sm" title={D.label(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} onClose={onClose}>
      <h3 className="menu-h">Add a workout</h3>
      <div className="sport-grid">
        {SPORTS.map(s => <button key={s} className={`sport-btn ${s}`} onClick={() => onPick(s)}><Icon name={s} size={26} />{cap(s)}</button>)}
      </div>
      {(onLibrary || onUpload) && <>
        <h3 className="menu-h">Add other</h3>
        <div className="row gap">
          {onLibrary && <button className="btn" onClick={onLibrary}><Icon name="library" />From workout library</button>}
          {onUpload && <button className="btn" onClick={onUpload}><Icon name="upload" />Upload file</button>}
        </div>
      </>}
    </Modal>
  );
}

function ActualLine({ a }) {
  const bits = [fmtDuration(a.duration_s), a.distance_m && fmtDistance(a.sport, a.distance_m), a.tss != null && `${Math.round(a.tss)} TSS`];
  const extra = [a.np ? `${a.np}W NP` : a.avg_power ? `${a.avg_power}W` : a.sport !== 'bike' && fmtSpeedFor(a.sport, a.avg_speed), a.avg_hr && `${a.avg_hr} bpm`, a.rpe && `RPE ${a.rpe}`];
  return <>
    <span className="m"><b>{bits.filter(Boolean).join(' · ')}</b></span>
    {extra.some(Boolean) && <span className="m">{extra.filter(Boolean).join(' · ')}</span>}
  </>;
}

export function ActivityChip({ a, onClick }) {
  return (
    <button className={`chip ${a.sport} c-unplanned`} onClick={onClick}>
      <span className="top"><Icon name={a.sport} size={15} /><i className="status" /></span>
      <span className="title">{a.title}</span>
      <ActualLine a={a} />
    </button>
  );
}

export function PlannedChip({ w, act, today, onClick, draggable }) {
  const lifts = w.exercises?.length;
  const sets = lifts ? w.exercises.reduce((n, x) => n + (parseInt(x.sets, 10) || 0), 0) : 0;
  const plan = [w.planned_duration_min && fmtDuration(w.planned_duration_min * 60), w.planned_distance_m && fmtDistance(w.sport === 'brick' ? 'bike' : w.sport, w.planned_distance_m),
    w.planned_tss && `${w.planned_tss} TSS`, lifts && `${lifts} lifts · ${sets} sets`].filter(Boolean).join(' · ');
  const st = compliance(w, act, today);
  return (
    <button className={`chip ${w.sport} c-${st}`} onClick={onClick} draggable={draggable}
      onDragStart={draggable ? e => e.dataTransfer.setData('text/plain', `move:${w.id}`) : undefined}>
      <span className="top"><Icon name={w.sport} size={15} />{act && <Icon name="check" size={14} />}<i className="status" /></span>
      <span className="title">{w.title}</span>
      {act ? <ActualLine a={act} /> : plan && <span className="m">{plan}</span>}
      {act && plan && <span className="m faint">Plan: {plan}</span>}
    </button>
  );
}

function WeekSummary({ acts, plan, fit, future }) {
  const secs = xs => xs.reduce((t, a) => t + (a.duration_s || 0), 0);
  const tss = Math.round(acts.reduce((t, a) => t + (a.tss || 0), 0));
  const plannedTss = Math.round(plan.reduce((t, w) => t + (+w.planned_tss || 0), 0));
  const plannedSec = plan.reduce((t, w) => t + (+w.planned_duration_min || 0) * 60, 0);
  const meters = acts.filter(a => a.sport !== 'swim').reduce((t, a) => t + (a.distance_m || 0), 0);
  const pct = plannedSec ? Math.min(100, Math.round((secs(acts) / plannedSec) * 100)) : 0;
  return (
    <div className="week-sum">
      {fit && !future && <div className="fff col">
        <i className="ctl">Fitness<b>{Math.round(fit.ctl)}</b></i><i className="atl">Fatigue<b>{Math.round(fit.atl)}</b></i><i className="tsb">Form<b>{Math.round(fit.tsb)}</b></i>
      </div>}
      <div className="wk-row"><span>Duration</span><b>{fmtDuration(secs(acts)) || '0:00'}{plannedSec > 0 && <small> / {fmtDuration(plannedSec)}</small>}</b></div>
      {plannedSec > 0 && <div className="bar" aria-label={`${pct}% of planned time`}><i style={{ width: `${pct}%` }} /></div>}
      <div className="wk-row"><span>Distance</span><b>{fmtDistance('run', meters)}</b></div>
      <div className="wk-row"><span>TSS</span><b>{tss}{plannedTss > 0 && <small> / {plannedTss}</small>}</b></div>
      {['swim', 'bike', 'run', 'strength'].map(s => {
        const xs = acts.filter(a => a.sport === s);
        if (!xs.length) return null;
        return <div key={s} className={`wk-row sport ${s}`}><span><Icon name={s} size={14} /></span>
          <b>{s === 'strength' ? `${xs.length}x` : fmtDistance(s, xs.reduce((t, a) => t + (a.distance_m || 0), 0))} · {fmtDuration(secs(xs))}</b></div>;
      })}
    </div>
  );
}
