import type { Engine } from '../engine/Engine';
import { STANDS } from '../engine/sandbox';
import { formatDays } from './format';
import { useUi } from './store';

const DAY = 86_400;
/** Above this share of the energy gained or lost, the paths can no longer be trusted. */
const WORST_ERROR = 1e-4;

/** Puts something else in the Sun's place. */
export function Sandbox({ engine }: { engine: Engine }) {
  const now = useUi((s) => s.hud?.sandbox ?? null);
  const helper = useUi((s) => s.helperLight);
  const setDisplay = useUi((s) => s.setDisplay);
  const nameOf = (id: string) => engine.solar!.body(id).name;
  const dark = now !== null && STANDS.find((s) => s.id === now.stand)!.light === null;
  return (
    <>
      <p className="note">Swap the Sun for something else and watch what gravity does to the planets.</p>
      <ul className="stands">
        {STANDS.map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={now?.stand === s.id} onClick={() => engine.dispatch({ type: 'sandbox', stand: s.id })}>
              <strong>{s.name}</strong>
              <span>{s.mass === 0 ? 'No mass at all' : s.mass === 1 ? 'As heavy as the Sun' : `${s.mass} × the Sun’s mass`}</span>
            </button>
          </li>
        ))}
      </ul>
      {now && (
        <>
          <div className="actions">
            <button type="button" className="action" onClick={() => engine.dispatch({ type: 'overview' })}>
              See the orbits
            </button>
            <button type="button" className="action" onClick={() => engine.dispatch({ type: 'sandbox', stand: null })}>
              Bring the Sun back
            </button>
          </div>
          <dl className="rows" data-testid="sandbox">
            <div>
              <dt>Time since the swap</dt>
              <dd>{formatDays(now.elapsed / DAY)}</dd>
            </div>
            <div>
              <dt>Energy error</dt>
              <dd data-testid="energy">{formatError(now.error)}</dd>
            </div>
          </dl>
          <ul className="events" role="status">
            {now.failed && <li>The orbits could not be worked out. Choose again to retry.</li>}
            {now.error > WORST_ERROR && <li>The error has grown too large to trust these paths.</li>}
            {now.leaving.length > 0 && <li>Flying away: {now.leaving.join(', ')}</li>}
            {now.moonFree && <li>The Moon has left the Earth</li>}
            {now.losses.map((l) => (
              <li key={l.id}>
                {nameOf(l.id)} hit {l.into === 'sun' ? 'what replaced the Sun' : nameOf(l.into)} after {formatDays(l.at / DAY)}
              </li>
            ))}
          </ul>
          {dark && (
            <label className="switch">
              <input type="checkbox" checked={helper} onChange={(e) => setDisplay({ helperLight: e.target.checked })} />
              <span>
                <strong>Helper light</strong>
                <span>Not real. Without it the planets are black</span>
              </span>
            </label>
          )}
          <p className="note">
            Faint lines are the real orbits, bright lines the new ones. The Sun, the eight planets and the Moon pull on one
            another by Newton’s law. Other moons keep their old orbits round their planets. Changing the date starts again from there.
          </p>
        </>
      )}
    </>
  );
}

/** Such as "0.0000012%". */
function formatError(share: number): string {
  const percent = share * 100;
  if (percent < 1e-9) return 'below 0.000000001%';
  return `${percent.toFixed(Math.min(20, Math.max(2, 1 - Math.floor(Math.log10(percent)))))}%`;
}
