import { useEffect, useMemo, useState } from 'react';

let library = null; // [name, focus, video, description], loaded on first use (~160 KB)
const loadLibrary = async () => (library ??= (await import('./exercises.json')).default);

const REPS = ['5', '6 - 8', '8 - 10', '8 - 12', '10', '12 - 15', '15 - 20', '30s', '45s', '60s', 'Max'];
const RESTS = ['30s', '60s', '90s', '2 mins', '3 mins', '4 mins', '5 mins'];
const uid = () => Math.random().toString(36).slice(2, 9);
export const newLift = (name = '', focus = '', video = '', notes = '') =>
  ({ id: uid(), group: '', name, focus, video, notes, sets: '3', reps: '10', rest: '60s', weight: '', tempo: '', rpe: '' });

// Coach builds the lift list; the athlete logs each set.
export default function StrengthEditor({ exercises, onChange }) {
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState('');
  const [lib, setLib] = useState(library);
  useEffect(() => { if (!lib) loadLibrary().then(setLib); }, [lib]);

  const focuses = useMemo(() => lib ? [...new Set(lib.flatMap(r => r[1].split(',').map(s => s.trim())).filter(Boolean))].sort() : [], [lib]);
  const results = useMemo(() => {
    if (!lib || (!query.trim() && !focus)) return [];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return lib.filter(r => words.every(w => r[0].toLowerCase().includes(w)) && (!focus || r[1].includes(focus))).slice(0, 60);
  }, [lib, query, focus]);

  const update = (i, patch) => onChange(exercises.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= exercises.length) return;
    const n = [...exercises]; [n[i], n[j]] = [n[j], n[i]]; onChange(n);
  };
  const add = lift => { onChange([...exercises, lift]); setQuery(''); };

  return (
    <div className="builder">
      <datalist id="reps-list">{REPS.map(r => <option key={r} value={r} />)}</datalist>
      <datalist id="rest-list">{RESTS.map(r => <option key={r} value={r} />)}</datalist>
      {exercises.map((x, i) => (
        <div key={x.id} className="lift">
          <div className="lift-head">
            <input className="grp" aria-label="Superset group" placeholder="A1" value={x.group} onChange={e => update(i, { group: e.target.value.toUpperCase() })} />
            <input className="name" aria-label="Exercise" value={x.name} onChange={e => update(i, { name: e.target.value })} />
            {x.focus && <span className="focus-tag">{x.focus}</span>}
            {x.video && <a className="btn sm" href={x.video} target="_blank" rel="noopener noreferrer">Video</a>}
            <button type="button" className="icon-btn" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="icon-btn" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="icon-btn" aria-label="Duplicate" onClick={() => onChange([...exercises.slice(0, i + 1), { ...x, id: uid() }, ...exercises.slice(i + 1)])}>⧉</button>
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => onChange(exercises.filter((_, j) => j !== i))}>×</button>
          </div>
          <div className="lift-grid">
            <label>Sets<input inputMode="numeric" value={x.sets} onChange={e => update(i, { sets: e.target.value })} /></label>
            <label>Reps / time<input list="reps-list" value={x.reps} onChange={e => update(i, { reps: e.target.value })} /></label>
            <label>Weight / load<input value={x.weight} placeholder="e.g. 185 lb, 25 lb ea, band" onChange={e => update(i, { weight: e.target.value })} /></label>
            <label>Rest<input list="rest-list" value={x.rest} onChange={e => update(i, { rest: e.target.value })} /></label>
            <label>Tempo<input value={x.tempo} placeholder="3-1-1-0" onChange={e => update(i, { tempo: e.target.value })} /></label>
            <label>RPE / RIR<input value={x.rpe} placeholder="RPE 8 / 2 RIR" onChange={e => update(i, { rpe: e.target.value })} /></label>
          </div>
          <input aria-label="Coaching cues" placeholder="Coaching cues" value={x.notes} onChange={e => update(i, { notes: e.target.value })} />
        </div>
      ))}

      <div className="panel" style={{ padding: 10 }}>
        <div className="row gap">
          <input className="grow" style={{ width: 'auto' }} aria-label="Search exercises" placeholder={lib ? `Search ${lib.length.toLocaleString()} exercises` : 'Loading exercises…'}
            value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="Filter by focus" style={{ width: 170 }} value={focus} onChange={e => setFocus(e.target.value)}>
            <option value="">All focus areas</option>{focuses.map(f => <option key={f}>{f}</option>)}
          </select>
          <button type="button" className="btn sm" onClick={() => add(newLift(query.trim()))}>+ Custom</button>
        </div>
        {results.length > 0 && (
          <div className="search-results" style={{ marginTop: 8 }}>
            {results.map(r => (
              <button type="button" key={r[0]} onClick={() => add(newLift(r[0], r[1], r[2], r[3]))}>
                <span><b>{r[0]}</b><br /><span className="small muted">{r[3]}</span></span>
                <span className="focus-tag">{r[1]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Athlete's set-by-set log for a strength session.
export function StrengthLog({ exercises, log, onChange }) {
  const setsFor = x => Math.max(1, Math.min(20, parseInt(x.sets, 10) || 1));
  const done = exercises.reduce((n, x) => n + (log[x.id] || []).filter(s => s?.done).length, 0);
  const total = exercises.reduce((n, x) => n + setsFor(x), 0);
  const put = (x, k, patch) => {
    const rows = [...(log[x.id] || [])];
    rows[k] = { reps: x.reps, weight: x.weight, ...rows[k], ...patch };
    onChange({ ...log, [x.id]: rows });
  };
  if (!exercises.length) return <p className="muted">No lifts planned.</p>;
  return (
    <div className="builder">
      <div className="row between"><span className="small muted">Tap a set's box when it's done. Change reps or weight to what you actually did.</span><b>{done} / {total} sets</b></div>
      {exercises.map(x => (
        <div key={x.id} className="lift">
          <div className="lift-head">
            {x.group && <span className="focus-tag">{x.group}</span>}
            <span className="name">{x.name}</span>
            <span className="small muted">{[x.sets && `${x.sets} x ${x.reps}`, x.weight, x.rest && `rest ${x.rest}`, x.tempo && `tempo ${x.tempo}`, x.rpe].filter(Boolean).join(' · ')}</span>
            {x.video && <a className="btn sm" href={x.video} target="_blank" rel="noopener noreferrer">Video</a>}
          </div>
          {x.notes && <p className="small muted">{x.notes}</p>}
          <div className="sets">
            {Array.from({ length: setsFor(x) }, (_, k) => {
              const s = (log[x.id] || [])[k] || {};
              return (
                <div key={k} className="set">
                  <span className="muted">Set {k + 1}</span>
                  <input type="text" aria-label={`${x.name} set ${k + 1} reps`} placeholder={x.reps} value={s.reps ?? ''} onChange={e => put(x, k, { reps: e.target.value })} />
                  <input type="text" aria-label={`${x.name} set ${k + 1} weight`} placeholder={x.weight || 'weight'} value={s.weight ?? ''} onChange={e => put(x, k, { weight: e.target.value })} />
                  <input type="checkbox" aria-label={`${x.name} set ${k + 1} done`} checked={!!s.done} onChange={e => put(x, k, { done: e.target.checked })} />
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
