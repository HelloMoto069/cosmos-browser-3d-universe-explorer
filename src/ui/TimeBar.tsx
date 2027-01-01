import { useState } from 'react';
import type { Engine } from '../engine/Engine';
import { STANDS } from '../engine/sandbox';
import { YEAR_LIMIT, yearOf, yearStart } from '../engine/sim/clock';
import { formatDate } from './format';
import { useUi } from './store';

export function TimeBar({ engine }: { engine: Engine }) {
  const hud = useUi((s) => s.hud);
  const helper = useUi((s) => s.helperLight);
  const [picking, setPicking] = useState(false);
  if (!hud) return null;
  const { day, time } = formatDate(hud.unixMs);
  const rate = hud.paused ? 'Paused' : `${hud.reversed ? '−' : ''}${hud.rateLabel}`;
  return (
    <div className="time" role="group" aria-label="Time">
      <div className="time-buttons">
        <button type="button" aria-label="Reverse time" aria-pressed={hud.reversed} onClick={() => engine.dispatch({ type: 'reverse' })}>
          <Icon d="M11 5 5 10l6 5M5 10h7a4 4 0 0 1 0 8" />
        </button>
        <button type="button" aria-label="Slower" onClick={() => engine.dispatch({ type: 'changeRate', steps: -1 })}>
          <Icon d="M5 10h10" />
        </button>
        <button type="button" aria-label={hud.paused ? 'Play' : 'Pause'} onClick={() => engine.dispatch({ type: 'togglePause' })}>
          <Icon d={hud.paused ? 'M7 5v10l8-5z' : 'M7 5v10M13 5v10'} />
        </button>
        <button type="button" aria-label="Faster" onClick={() => engine.dispatch({ type: 'changeRate', steps: 1 })}>
          <Icon d="M5 10h10M10 5v10" />
        </button>
        <span className="rate" data-testid="rate">
          {rate}
        </span>
        <button type="button" className="text" onClick={() => engine.dispatch({ type: 'realTime' })}>
          Now
        </button>
      </div>
      <button type="button" className="date" data-testid="date" aria-expanded={picking} aria-label="Change date" onClick={() => setPicking(!picking)}>
        <strong>{day}</strong> <span>{time}</span>
      </button>
      {hud.sandbox && (
        <span className="tag sandbox" title={`${hud.sandbox.name} in place of the Sun. These orbits are worked out, not real.`}>
          {hud.sandbox.waiting && !hud.sandbox.failed ? 'Sandbox, working…' : 'Sandbox'}
        </span>
      )}
      {helper && hud.sandbox && !STANDS.find((s) => s.id === hud.sandbox!.stand)?.light && <span className="tag">Helper light, not real</span>}
      {hud.accuracy !== 'good' && (
        <span
          className="tag"
          title={hud.accuracy === 'lower' ? "JPL's more accurate planet table covers 1800 to 2050" : 'JPL has no planet data before 3000 BC or after 3000 AD. Orbits keep their last shape.'}
        >
          {hud.accuracy === 'lower' ? 'Lower accuracy' : 'Approximate'}
        </span>
      )}
      {hud.tooFast && (
        <span className="tag" title="Time runs so fast that this would only flicker, so it is held still. Slow down to see it move.">
          Too fast to show
        </span>
      )}
      {hud.starsStopped && (
        <span className="tag" title="Straight paths no longer hold after a million years, so real stars stay where they are by then.">
          Stars held still
        </span>
      )}
      {picking && <DateForm engine={engine} start={hud.unixMs} onDone={() => setPicking(false)} />}
    </div>
  );
}

function DateForm({ engine, start, onDone }: { engine: Engine; start: number; onDone: () => void }) {
  // Beyond what a Date can hold only the year counts, so the form starts at 1 January.
  const [now] = useState(() => new Date(start));
  const [day, setDay] = useState(String(now.getUTCDate() || 1));
  const [month, setMonth] = useState(String(now.getUTCMonth() + 1 || 1));
  const [year, setYear] = useState(String(yearOf(start)));
  const [error, setError] = useState('');

  const submit = () => {
    const [d, m, y] = [Number(day), Number(month), Number(year.replaceAll(',', '').replace('−', '-'))];
    if (Math.abs(y) > YEAR_LIMIT) return setError('Choose a year up to a billion years from now.');
    // Leap years repeat every 400, so days are checked in a year that any Date can hold.
    const like = ((y % 400) + 400) % 400;
    const date = new Date(0);
    // setUTCFullYear accepts years before 100 AD, which the Date constructor misreads.
    date.setUTCFullYear(like, m - 1, d);
    date.setUTCHours(12);
    const real = [d, m, y].every(Number.isInteger) && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
    if (!real) return setError('That date does not exist.');
    const intoYear = date.getTime() - yearStart(like);
    engine.dispatch({ type: 'setDate', unixMs: yearStart(y) + intoYear });
    onDone();
  };

  return (
    <form
      className="date-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onDone()}
    >
      <label>
        Day
        <input inputMode="numeric" size={2} value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label>
        Month
        <input inputMode="numeric" size={2} value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <label>
        Year
        <input size={8} value={year} onChange={(e) => setYear(e.target.value)} />
      </label>
      <button type="submit" className="action">
        Set date
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} />
  </svg>
);
