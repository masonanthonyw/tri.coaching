import { useState } from 'react';
import { PHASES, STROKES, EQUIPMENT, TARGETS_FOR, TARGET_LABEL, newStep, newRepeat, targetText, flatten, stepSeconds, intensity } from './structure.js';
import { ClockInput, DistanceInput } from './fields.jsx';
import { ZONE_COLORS } from './metrics.js';

const modeLabel = (type, sport) => ({
  power: ['% FTP', 'W'], hr: ['% LTHR', 'bpm'], pace: ['% thresh', sport === 'swim' ? '/100yd' : '/mi'],
}[type] || ['', '']);

// Edits a list of steps and repeat blocks (one level of repeats, like Garmin and TrainingPeaks).
export default function StepEditor({ items, sport, athlete, onChange }) {
  const stepSport = st => (sport === 'brick' ? st.sport || 'bike' : sport);
  const update = (i, v) => onChange(items.map((x, j) => (j === i ? v : x)));
  const remove = i => onChange(items.filter((_, j) => j !== i));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const dup = i => onChange([...items.slice(0, i + 1), structuredClone(items[i]), ...items.slice(i + 1)]);
  const defSport = sport === 'brick' ? 'bike' : undefined;

  return (
    <div className="builder">
      {items.map((it, i) => it.kind === 'repeat' ? (
        <div key={i} className="repeat">
          <div className="repeat-head">
            <span>Repeat</span>
            <input type="number" min="1" max="99" aria-label="Repeat count" value={it.reps}
              onChange={e => update(i, { ...it, reps: e.target.value })} />
            <span className="muted small">times</span>
            <span className="grow" />
            <Actions onUp={() => move(i, -1)} onDown={() => move(i, 1)} onDup={() => dup(i)} onDel={() => remove(i)} />
          </div>
          {it.steps.map((st, k) => (
            <StepRow key={k} step={st} sport={stepSport(st)} brick={sport === 'brick'} athlete={athlete}
              onChange={v => update(i, { ...it, steps: it.steps.map((x, j) => (j === k ? v : x)) })}
              onDel={() => update(i, { ...it, steps: it.steps.filter((_, j) => j !== k) })}
              onDup={() => update(i, { ...it, steps: [...it.steps.slice(0, k + 1), structuredClone(st), ...it.steps.slice(k + 1)] })}
              onUp={() => k > 0 && update(i, { ...it, steps: swap(it.steps, k, k - 1) })}
              onDown={() => k < it.steps.length - 1 && update(i, { ...it, steps: swap(it.steps, k, k + 1) })} />
          ))}
          <div><button type="button" className="btn sm" onClick={() => update(i, { ...it, steps: [...it.steps, newStep('active', defSport)] })}>+ Step in repeat</button></div>
        </div>
      ) : (
        <StepRow key={i} step={it} sport={stepSport(it)} brick={sport === 'brick'} athlete={athlete} onChange={v => update(i, v)}
          onDel={() => remove(i)} onDup={() => dup(i)} onUp={() => move(i, -1)} onDown={() => move(i, 1)} />
      ))}
    </div>
  );
}

// Blocks to click onto the end of the workout, drawn as mini bar profiles like TrainingPeaks' builder.
const BLOCKS = [
  ['Warm up', [40, 55, 70], s => newStep('warmup', s)],
  ['Interval', [85], s => newStep('active', s)],
  ['Recovery', [35], s => newStep('recovery', s)],
  ['Cool down', [70, 55, 40], s => newStep('cooldown', s)],
  ['Repeat: 2 steps', [85, 35, 85, 35], newRepeat],
  ['Repeat: 3 steps', [70, 95, 35, 70, 95, 35], s => ({ kind: 'repeat', reps: 3, steps: [newStep('active', s), newStep('active', s), newStep('recovery', s)] })],
  ['Rest', [8], s => newStep('rest', s)],
];
export function BlockPalette({ sport, onAdd }) {
  const s = sport === 'brick' ? 'bike' : undefined;
  return (
    <div className="palette">
      <span className="small muted">Click blocks to build the workout</span>
      <div className="palette-grid">
        {BLOCKS.map(([name, bars, make]) => (
          <button key={name} type="button" title={name} aria-label={`Add ${name}`} onClick={() => onAdd(make(s))}>
            {bars.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}
          </button>
        ))}
        {sport === 'brick' && <button type="button" className="txt" onClick={() => onAdd({ ...newStep('active', 'run'), name: 'Transition run' })}>+ Run off bike</button>}
      </div>
    </div>
  );
}

const swap = (arr, a, b) => { const n = [...arr]; [n[a], n[b]] = [n[b], n[a]]; return n; };

function Actions({ onUp, onDown, onDup, onDel, onMore, moreOpen }) {
  return (
    <div className="row step-actions" style={{ gap: 2, flexWrap: 'nowrap' }}>
      {onMore && <button type="button" className="icon-btn" aria-expanded={moreOpen} aria-label="More options" title="More options" onClick={onMore}>{moreOpen ? '−' : '+'}</button>}
      <button type="button" className="icon-btn" aria-label="Move up" title="Move up" onClick={onUp}>↑</button>
      <button type="button" className="icon-btn" aria-label="Move down" title="Move down" onClick={onDown}>↓</button>
      <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate" onClick={onDup}>⧉</button>
      <button type="button" className="icon-btn" aria-label="Delete" title="Delete" onClick={onDel}>×</button>
    </div>
  );
}

function StepRow({ step, sport, brick, athlete, onChange, onDel, onDup, onUp, onDown }) {
  const [more, setMore] = useState(false);
  const set = patch => onChange({ ...step, ...patch });
  const t = step.target || { type: 'none' };
  const setT = patch => set({ target: { ...t, ...patch } });
  const types = TARGETS_FOR[sport] || TARGETS_FOR.other;
  const [pctLabel, absLabel] = modeLabel(t.type, sport);
  const paceAbs = t.type === 'pace' && t.mode === 'abs';
  const unit = step.dur.unit || (sport === 'swim' ? 'yd' : sport === 'run' ? 'mi' : 'mi');

  return (
    <div className={`step ph-${step.phase}`}>
      <div className="step-row">
        <label>Step<select value={step.phase} onChange={e => set({ phase: e.target.value })}>
          {Object.entries(PHASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Name<input value={step.name} placeholder={PHASES[step.phase]} onChange={e => set({ name: e.target.value })} /></label>
        {brick ? <label>Sport<select value={step.sport || 'bike'} onChange={e => set({ sport: e.target.value })}>
          <option value="bike">Bike</option><option value="run">Run</option><option value="swim">Swim</option></select></label>
          : <label>Ends by<select value={step.dur.type} onChange={e => set({ dur: { ...step.dur, type: e.target.value, value: e.target.value === 'time' ? 300 : e.target.value === 'distance' ? (sport === 'swim' ? 91.44 : 1609.344) : '' } })}>
            <option value="time">Time</option><option value="distance">Distance</option><option value="open">Lap button</option></select></label>}
        <label>{step.dur.type === 'distance' ? 'Distance' : step.dur.type === 'time' ? 'Time' : ' '}
          {step.dur.type === 'time' && <ClockInput label="Step time" value={step.dur.value} onChange={v => set({ dur: { ...step.dur, value: v } })} />}
          {step.dur.type === 'distance' && <DistanceInput label="Step distance" meters={step.dur.value} unit={unit}
            onChange={(m, u) => set({ dur: { ...step.dur, value: m, unit: u } })} />}
          {step.dur.type === 'open' && <span className="muted small" style={{ height: 34, display: 'flex', alignItems: 'center' }}>Press lap</span>}
        </label>
        <label>Target<select value={t.type} onChange={e => setT({ type: e.target.value, mode: 'pct', low: '', high: '' })}>
          {types.map(k => <option key={k} value={k}>{TARGET_LABEL[k]}</option>)}</select></label>
        {['power', 'hr', 'pace'].includes(t.type) ? (
          <label>As<select value={t.mode} onChange={e => setT({ mode: e.target.value, low: '', high: '' })}>
            <option value="pct">{pctLabel}</option><option value="abs">{absLabel}</option></select></label>
        ) : <span />}
        {t.type !== 'none' ? <>
          <label>Low{paceAbs ? <ClockInput bareSeconds label="Low pace" value={t.low} onChange={v => setT({ low: v })} />
            : <input type="number" inputMode="decimal" value={t.low} onChange={e => setT({ low: e.target.value })} />}</label>
          <label>High{paceAbs ? <ClockInput bareSeconds label="High pace" value={t.high} onChange={v => setT({ high: v })} />
            : <input type="number" inputMode="decimal" value={t.high} onChange={e => setT({ high: e.target.value })} />}</label>
        </> : <><span /><span /></>}
        <Actions onUp={onUp} onDown={onDown} onDup={onDup} onDel={onDel} onMore={() => setMore(!more)} moreOpen={more} />
      </div>
      {brick && (
        <div className="row gap small">
          <label style={{ width: 140 }}>Ends by<select value={step.dur.type} onChange={e => set({ dur: { ...step.dur, type: e.target.value } })}>
            <option value="time">Time</option><option value="distance">Distance</option><option value="open">Lap button</option></select></label>
        </div>
      )}
      <div className="means">{targetText({ ...step, sport }, athlete) || ' '}</div>
      {more && (
        <div className="step-more">
          {sport === 'bike' && <>
            <label>Cadence low (rpm)<input type="number" value={step.cadence?.low ?? ''} onChange={e => set({ cadence: { ...step.cadence, low: e.target.value } })} /></label>
            <label>Cadence high (rpm)<input type="number" value={step.cadence?.high ?? ''} onChange={e => set({ cadence: { ...step.cadence, high: e.target.value } })} /></label>
            <label>Position<select value={step.position || ''} onChange={e => set({ position: e.target.value })}>
              <option value="">Any</option><option>Aero</option><option>Hoods</option><option>Drops</option><option>Seated</option><option>Standing</option></select></label>
          </>}
          {sport === 'run' && <>
            <label>Cadence low (spm)<input type="number" value={step.cadence?.low ?? ''} onChange={e => set({ cadence: { ...step.cadence, low: e.target.value } })} /></label>
            <label>Cadence high (spm)<input type="number" value={step.cadence?.high ?? ''} onChange={e => set({ cadence: { ...step.cadence, high: e.target.value } })} /></label>
            <label>Terrain<select value={step.terrain || ''} onChange={e => set({ terrain: e.target.value })}>
              <option value="">Any</option><option>Flat</option><option>Hills</option><option>Track</option><option>Trail</option><option>Treadmill</option></select></label>
            <label>Incline (%)<input type="number" value={step.incline ?? ''} onChange={e => set({ incline: e.target.value })} /></label>
          </>}
          {sport === 'swim' && <>
            <label>Stroke<select value={step.swim?.stroke || 'Free'} onChange={e => set({ swim: { ...step.swim, stroke: e.target.value } })}>
              {STROKES.map(s => <option key={s}>{s}</option>)}</select></label>
            <label>Send-off (on)<ClockInput bareSeconds label="Send-off" placeholder="1:45" value={step.swim?.sendoff} onChange={v => set({ swim: { ...step.swim, sendoff: v } })} /></label>
            <div style={{ gridColumn: 'span 2' }}>
              <span className="small muted" style={{ fontWeight: 600 }}>Equipment</span>
              <div className="chips">{EQUIPMENT.map(eq => {
                const on = step.swim?.equipment?.includes(eq);
                return (
                  <label key={eq} className={on ? 'on' : ''}>
                    <input type="checkbox" checked={!!on} onChange={() => set({ swim: { ...step.swim, equipment: on ? step.swim.equipment.filter(x => x !== eq) : [...(step.swim?.equipment || []), eq] } })} />{eq}
                  </label>
                );
              })}</div>
            </div>
          </>}
          <label style={{ gridColumn: '1 / -1' }}>Step notes (cues for the athlete)<input value={step.notes || ''} onChange={e => set({ notes: e.target.value })} placeholder="e.g. smooth, high cadence, stay seated" /></label>
        </div>
      )}
    </div>
  );
}

// Bar profile of the workout: width is time, height is effort, colour is zone.
export function WorkoutGraph({ items, sport, athlete, big }) {
  const flat = flatten(items, sport);
  const secs = flat.map(st => stepSeconds(st, athlete) || 60);
  const total = secs.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className={`wgraph${big ? ' big' : ''}`} role="img" aria-label="Workout profile">
      {flat.map((st, i) => {
        const inten = intensity(st, athlete);
        const zone = inten < 0.56 ? 0 : inten < 0.76 ? 1 : inten < 0.91 ? 2 : inten < 1.06 ? 3 : inten < 1.21 ? 4 : 5;
        return <i key={i} title={`${PHASES[st.phase]} ${Math.round(inten * 100)}%`}
          style={{ flexGrow: secs[i] / total, height: `${Math.max(6, Math.min(100, inten * 66.7))}%`, background: st.phase === 'rest' ? '#D4D4D8' : ZONE_COLORS[zone] }} />;
      })}
    </div>
  );
}
