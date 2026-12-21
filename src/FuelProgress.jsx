import { useState } from 'react';
import * as D from './dates.js';
import { Icon } from './icons.jsx';
import { fmtDuration } from './metrics.js';
import { LEVEL, insights, refKg, round } from './fuel.js';
import { useWidth } from './ui.jsx';
import { Level, fluid, kgIn, num, wUnit } from './fuelui.jsx';

const avg = (xs, f) => (xs.length ? xs.reduce((t, x) => t + f(x), 0) / xs.length : 0);

// --- Progress ---
export default function Progress({ ctx }) {
  const { data, t, n } = ctx, [span, setSpan] = useState(14);
  const row = date => ({ date, plan: ctx.plan(date), log: data.days[date] });
  const rows = Array.from({ length: span }, (_, i) => row(D.addDays(t, i + 1 - span)));
  const weights = Object.values(data.days).filter(d => d.weight_kg && d.date <= t).map(d => ({ date: d.date, kg: d.weight_kg })).sort((a, b) => (a.date > b.date ? 1 : -1));
  const week = (from, days) => {
    const xs = Array.from({ length: days }, (_, i) => row(D.addDays(from, i))).filter(r => r.date <= t), logged = xs.filter(r => r.plan.eaten[0] > 0), done = xs.flatMap(r => r.plan.sessions.filter(s => s.done));
    return { secs: done.reduce((s, x) => s + x.seconds, 0), kcal: done.reduce((s, x) => s + x.kcal, 0), logged: logged.length, carbs: avg(logged, r => r.plan.eaten[3]), protein: avg(logged, r => r.plan.eaten[1]), ate: avg(logged, r => r.plan.eaten[0]) };
  };
  const now = week(D.monday(t), 7), last = week(D.addDays(D.monday(t), -7), 7);
  const kinds = { warn: ['Watch', 'alert'], good: ['On track', 'check'], note: ['Note', 'info'] };
  return (
    <div className="stack">
      <div className="panel">
        <h2>This week and last week</h2>
        <div className="table-wrap" style={{ marginTop: 10 }}><table>
          <thead><tr><th /><th>Training</th><th>Training burn</th><th>Days logged</th><th>Calories a day</th><th>Carbs a day</th><th>Protein a day</th></tr></thead>
          <tbody>{[['This week', now], ['Last week', last]].map(([name, w]) => <tr key={name}><td><b>{name}</b></td><td>{fmtDuration(w.secs) || '0:00'}</td><td>{num(w.kcal)} kcal</td><td>{w.logged}</td><td>{w.logged ? num(w.ate) : '—'}</td><td>{w.logged ? `${num(w.carbs)} g` : '—'}</td><td>{w.logged ? `${num(w.protein)} g` : '—'}</td></tr>)}</tbody>
        </table></div>
      </div>
      <div className="panel">
        <h2>What stands out</h2>
        <ul className="insights">{insights(rows, weights).map(([kind, text]) => <li key={text} className={kind}><span><Icon name={kinds[kind][1]} size={15} />{kinds[kind][0]}</span><p>{text}</p></li>)}</ul>
      </div>
      <div className="row"><div className="seg" role="group" aria-label="Range">{[14, 28].map(d => <button key={d} className={span === d ? 'on' : ''} aria-pressed={span === d} onClick={() => setSpan(d)}>Last {d} days</button>)}</div></div>
      <div className="grid2">
        <DayBars title="Carbs by day" unit=" g" rows={rows} ate={r => r.plan.eaten[3]} goal={r => r.plan.total.c} />
        <DayBars title="Calories by day" unit=" kcal" rows={rows} ate={r => r.plan.eaten[0]} goal={r => r.plan.total.k} />
      </div>
      <Weights xs={weights} units={n.units} goal={n.goal_weight_kg} />
      <details className="panel more"><summary>See every day as a table</summary>
        <div className="table-wrap" style={{ marginTop: 10 }}><table>
          <thead><tr><th>Day</th><th>Plan</th><th>Calories</th><th>Carbs</th><th>Protein</th><th>Fat</th><th>Fiber</th><th>Water</th><th>Sleep</th></tr></thead>
          <tbody>{[...rows].reverse().map(({ date, plan: p, log }) => <tr key={date}><td>{D.label(date)}</td><td><Level level={p.level}>{p.race ? 'Race' : p.load ? 'Load' : LEVEL[p.level]}</Level></td>
            {[[0, 'k'], [3, 'c'], [1, 'p'], [2, 'f']].map(([i, k]) => <td key={k}>{p.eaten[0] ? num(p.eaten[i]) : '—'} <span className="faint">/ {num(p.total[k])}</span></td>)}
            <td>{p.eaten[0] ? `${Math.round(p.eaten[4])} g` : '—'}</td><td>{log?.water_ml ? fluid(log.water_ml, n.units) : '—'}</td><td>{log?.checkin?.sleep ? `${log.checkin.sleep} h` : '—'}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  );
}

// What was eaten as bars, with a line across each day at its target.
function DayBars({ title, unit, rows, ate, goal }) {
  const [hit, setHit] = useState(null);
  const top = round(Math.max(...rows.map(r => Math.max(ate(r), goal(r)))) * 1.08, unit === ' g' ? 100 : 500), r = rows[hit];
  return (
    <figure className="chart">
      <div className="panel-head"><h2>{title}</h2><div className="legend"><span><i style={{ '--k': 'var(--ate)' }} />Eaten</span><span><i className="goal" />Target</span></div></div>
      <div className="dbars" onPointerLeave={() => setHit(null)}>
        {[1, 0.5].map(f => <span key={f} className="dgrid" style={{ bottom: `${f * 100}%` }}>{num(top * f)}</span>)}
        {rows.map((x, i) => (
          <div key={x.date} className={`dbar${i === hit ? ' on' : ''}`} tabIndex={0} role="img" aria-label={`${D.label(x.date)}: ${num(ate(x))} of ${num(goal(x))}${unit}`}
            onPointerEnter={() => setHit(i)} onPointerDown={() => setHit(i)} onFocus={() => setHit(i)} onBlur={() => setHit(null)}>
            <i style={{ height: `${(ate(x) / top) * 100}%` }} /><em style={{ bottom: `${(goal(x) / top) * 100}%` }} /></div>
        ))}
        {r && <div className="tip" style={{ [hit < rows.length / 2 ? 'left' : 'right']: `${(((hit < rows.length / 2 ? hit : rows.length - 1 - hit) + 1) / rows.length) * 100}%` }}>
          <b>{D.label(r.date)}</b><span>Eaten: {ate(r) ? `${num(ate(r))}${unit}` : 'not logged'}</span><span>Target: {num(goal(r))}{unit}</span><span>{r.plan.title}</span></div>}
      </div>
      <div className="dlabels">{rows.map((x, i) => <span key={x.date}>{(rows.length - 1 - i) % (rows.length > 14 ? 7 : 2) === 0 ? D.label(x.date, { month: 'numeric', day: 'numeric' }) : ''}</span>)}</div>
    </figure>
  );
}

function Weights({ xs, units, goal }) {
  if (xs.length < 2) return <div className="panel"><h2>Weight</h2><p className="muted" style={{ marginTop: 6 }}>Save your weight on the Plan tab on two or more days to see the trend.</p></div>;
  return <WeightChart xs={xs} units={units} goal={goal} />;
}
function WeightChart({ xs, units, goal }) {
  const [hit, setHit] = useState(null), [ref, W] = useWidth(900);
  const H = 200, pad = 40, t0 = D.parse(xs[0].date), days = Math.max(1, (D.parse(xs.at(-1).date) - t0) / 864e5), ys = xs.map(x => kgIn(x.kg, units));
  const lo = Math.floor(Math.min(...ys) - 1), hi = Math.ceil(Math.max(...ys) + 1);
  const at = xs.map((x, i) => [pad + ((D.parse(x.date) - t0) / 864e5 / days) * (W - pad - 16), 12 + (1 - (ys[i] - lo) / (hi - lo)) * (H - 40)]);
  const near = e => { const b = e.currentTarget.getBoundingClientRect(), x = e.clientX - b.left; setHit(at.reduce((a, p, i) => (Math.abs(p[0] - x) < Math.abs(at[a][0] - x) ? i : a), 0)); };
  const i = hit ?? xs.length - 1, change = Math.round((ys.at(-1) - ys[0]) * 10) / 10;
  return (
    <figure className="chart">
      <div className="panel-head"><h2>Weight</h2><span className="small muted">{D.label(xs[i].date)}: <b className="strong">{ys[i]} {wUnit(units)}</b>{hit == null && `, ${change > 0 ? '+' : ''}${change} since ${D.label(xs[0].date, { month: 'short', day: 'numeric' })}`}{goal > 0 && `, goal ${kgIn(goal, units)}`}</span></div>
      <svg ref={ref} width="100%" height={H} role="img" aria-label={`Weight from ${ys[0]} to ${ys.at(-1)} ${wUnit(units)}`} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setHit(null)}>
        {[lo, (lo + hi) / 2, hi].map(v => { const y = 12 + (1 - (v - lo) / (hi - lo)) * (H - 40); return <g key={v}><line x1={pad} x2={W - 8} y1={y} y2={y} stroke="#EDEDEB" /><text x={pad - 6} y={y + 4} textAnchor="end">{v}</text></g>; })}
        <path d={at.map((p, j) => `${j ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('')} fill="none" stroke="var(--ate)" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={at[i][0]} cy={at[i][1]} r="5" fill="var(--ate)" stroke="#fff" strokeWidth="2" />
        <text x={pad} y={H - 6}>{D.label(xs[0].date, { month: 'short', day: 'numeric' })}</text><text x={W - 8} y={H - 6} textAnchor="end">{D.label(xs.at(-1).date, { month: 'short', day: 'numeric' })}</text>
      </svg>
    </figure>
  );
}

// --- Learn ---
const SOURCES = [
  ['Nutrition and Athletic Performance, joint position statement (2016)', '10.1249/MSS.0000000000000852'],
  ['Carbohydrates for training and competition (2011)', '10.1080/02640414.2011.585473'],
  ['Carbohydrate intake during exercise (2014)', '10.1007/s40279-014-0148-z'],
  ['ISSN position stand on protein and exercise (2017)', '10.1186/s12970-017-0177-8'],
  ['IOC consensus on dietary supplements (2018)', '10.1136/bjsports-2018-099027'],
  ['IOC consensus on Relative Energy Deficiency in Sport (2023)', '10.1136/bjsports-2023-106994'],
  ['Mifflin-St Jeor resting energy equation (1990)', '10.1093/ajcn/51.2.241'],
];
const L = ({ title, children, open }) => <details className="lesson" open={open}><summary>{title}</summary><div className="stack">{children}</div></details>;
const Table = ({ head, rows }) => <div className="table-wrap"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i} className="wrap">{i ? c : <b>{c}</b>}</td>)}</tr>)}</tbody></table></div>;

export function Learn({ ctx }) {
  const kg = refKg(ctx.n), g = x => `${round(x * kg)} g`;
  return (
    <div className="learn">
      <p className="muted">Short lessons on eating for swim, bike and run. The gram numbers are for {ctx.on ? 'your weight' : 'a 70 kg athlete until you finish Setup'}.</p>
      <L title="How your plan is built" open>
        <p>The app adds up three things: what your body burns at rest, what daily life adds, and what each workout on your calendar should cost. When the watch file comes in, the real number replaces the estimate, so an extra 5 miles means more food that day.</p>
        <p>Protein stays about the same every day. Carbs follow the training. Fat fills in what is left. That is why a rest day and a long ride day look so different on the same body.</p>
      </L>
      <L title="What red, amber and green mean">
        <p>The colors tell you how many carbs a meal holds for your size, and how many the day's training burns. Red is low, amber is moderate, green is high. Red doesn't mean bad. Easy days are mostly red and amber meals, and big days mostly green.</p>
        <Table head={['Color', 'Carbs in one meal', 'Days like this']} rows={[['Red, low', `up to ${g(0.8)}`, 'Rest, strength, or a short easy session'], ['Amber, moderate', `up to ${g(1.35)}`, 'About an hour easy, or two short sessions'], ['Green, high', `more than ${g(1.35)}`, 'Hard or long sessions, carb loads and races']]} />
      </L>
      <L title="Before training">
        <p>The aim is to start topped up without food sitting in your stomach. Eat a full meal 2 to 4 hours out, or a small low fiber snack 30 to 60 minutes out.</p>
        <Table head={['Session', 'Carbs before']} rows={[['Under 1 hour, bike or run', 'Nothing needed'], ['1 to 2 hours easy', `Low, about ${g(0.4)}`], ['1 to 2 hours hard', `Moderate, about ${g(0.75)}`], ['2 hours and up running, 2.5 and up riding', `High, about ${g(1.3)}`], ['Swims', `One step higher than a run of the same length, since you can't eat in the water`]]} />
      </L>
      <L title="During training">
        <p>Past an hour or so, carbs you take in spare the ones stored in your muscles. Start in the first 20 minutes and keep going on a timer, not by feel.</p>
        <Table head={['Length', 'Easy', 'Hard or racing']} rows={[['Under 1 hour', 'Water', 'Water'], ['1 to 1.5 hours', 'Water', '30 to 50 g an hour'], ['1.5 to 2 hours', '30 to 50 g an hour', '50 to 70 g an hour'], ['2 to 2.5 hours', '45 to 60 g an hour', '70 to 90 g an hour'], ['Over 2.5 hours', '60 to 80 g an hour', '70 to 90 g an hour, more if you have tested it']]} />
        <p>Above 60 g an hour, use products that mix glucose (or maltodextrin) with fructose. The gut takes those in by two separate doors, so more gets through.</p>
      </L>
      <L title="After training">
        <p>Eat within an hour or so of long or hard work: about {g(0.4)} of protein with {g(1.2)} of carbs. After an easy session your next normal meal does the job. It matters most when you train again the same day.</p>
      </L>
      <L title="Drinking and salt">
        <p>Sweat rates run from about half a liter to over two liters an hour, so copying someone else's bottle plan rarely works. Do a sweat test, then drink back about 60 to 80% of what you lose. Drinking more than you sweat is dangerous on long days because it waters down the sodium in your blood.</p>
        <p>Sessions past an hour, and any in the heat, go better with 300 to 600 mg of sodium an hour. Heavy, salty sweaters need more.</p>
      </L>
      <L title="Train your gut">
        <p>Taking in 80 or 90 g an hour is a skill. Pick one long session a week, take a set amount every 20 minutes, and move up by 10 g an hour once it feels fine twice. Give it 6 to 10 weeks before a race, and practice with the products you will race on.</p>
      </L>
      <L title="Carb loading and race morning">
        <p>For races over about 90 minutes, two days of extra carbs fill your muscles. This app uses 7 to 9 g per kg a day, and published advice goes up to 10 to 12 if you can handle it. Swap in white rice, pasta, bread, juice and ripe fruit, and cut back on fat and fiber to make room. Expect to gain 2 to 4 pounds of water. That is the point.</p>
        <p>Race breakfast is 3 to 4 hours before the start, then a sports drink an hour out and a gel in the last 10 minutes. Nothing new on race day.</p>
      </L>
      <L title="Eating enough">
        <p>Training hard on too little food for weeks costs more than speed. Signs include missed periods, low sex drive, poor sleep, feeling cold, getting sick a lot, repeat bone injuries and workouts that stop improving. Doctors call it Relative Energy Deficiency in Sport. If that sounds familiar, eat more and see a sports doctor or dietitian.</p>
        <p>This app never sets a day below a safety floor based on your body, even with weight loss on.</p>
      </L>
      <L title="Losing weight while you train">
        <p>Go slowly, about half a pound to a pound a week, and keep it away from big training. The plan trims at most 500 calories or 15%, half that on big days, and nothing in race week. Protein goes up to protect muscle. Weight loss stays off if you are under 18 or already light for your height.</p>
      </L>
      <L title="Portions by hand">
        <Table head={['Food', 'By hand', 'About']} rows={[['Protein', 'A palm of chicken, fish, tofu or lean beef', '25 to 30 g protein'], ['Cooked carbs', 'A cupped hand of rice, pasta or potato', '25 to 30 g carbs'], ['Fruit', 'One piece the size of a fist', '20 to 25 g carbs'], ['Vegetables', 'A fist', '5 to 10 g carbs, plus fiber'], ['Fats', 'A thumb of oil, butter or nut butter', '8 to 12 g fat']]} />
      </L>
      <L title="Supplements worth knowing about">
        <p>Food does nearly all the work. For adults, a few have good evidence: caffeine (about {round(3 * kg, 10)} mg an hour before for you, less if you are sensitive), creatine (3 to 5 g a day, more useful for strength and sprints), and beetroot juice (2 to 3 hours before). Try them in training first, and buy ones tested by NSF Certified for Sport or Informed Sport. Under 18, skip them unless your doctor says otherwise.</p>
      </L>
      <L title="Where the numbers come from">
        <p>Most foods use Health Canada's <a href="https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/nutrient-data.html" target="_blank" rel="noreferrer">Canadian Nutrient File</a> (contains information licensed under the Open Government Licence, Canada). Packaged and sports foods in the built-in list use typical label values. Scanned and online packaged foods come from <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a>. Recipe numbers are worked out from their ingredients.</p>
        <p>The training guidance follows these papers:</p>
        <ul>{SOURCES.map(([name, doi]) => <li key={doi}><a href={`https://doi.org/${doi}`} target="_blank" rel="noreferrer">{name}</a></li>)}</ul>
      </L>
      <p className="small muted">This is general guidance for healthy athletes, not medical advice. If you have diabetes, kidney disease or a history of disordered eating, or you are pregnant, work with a doctor or dietitian.</p>
    </div>
  );
}
