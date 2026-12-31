import type { Engine } from '../engine/Engine';
import { isTextureId } from '../render/TextureStore';
import { describe, factsFor, notesFor, sourcesFor } from './facts';
import { useUi } from './store';

export function InfoCard({ engine }: { engine: Engine }) {
  const targetId = useUi((s) => s.hud?.targetId);
  const travelling = useUi((s) => s.hud?.travelling ?? false);
  const open = useUi((s) => s.infoOpen);
  const toggle = useUi((s) => s.toggleInfo);
  // Distances change with the date, so this follows the 10 Hz snapshot while open.
  useUi((s) => (s.infoOpen ? s.hud?.unixMs : 0));
  if (!engine.solar || !targetId) return null;
  const body = engine.solar.body(targetId);
  return (
    <section className="info" aria-label="Selected body">
      <header>
        <button type="button" className="info-title" aria-expanded={open} onClick={toggle}>
          <h2>{body.name}</h2>
          <span>{describe(body)}</span>
        </button>
        <button type="button" className="action" disabled={travelling} onClick={() => engine.dispatch({ type: 'goTo' })}>
          {travelling ? 'Travelling…' : 'Go to'}
        </button>
      </header>
      {open && (
        <div className="info-body">
          <p className="tags">
            <span className="tag">Real data</span>
            {!isTextureId(body.id) && <span className="tag">Placeholder surface</span>}
          </p>
          <dl className="rows">
            {factsFor(body).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {notesFor(body).map((n) => (
            <p key={n} className="note">
              {n}
            </p>
          ))}
          <ul className="sources">
            {sourcesFor(body).map(([label, url]) => (
              <li key={label}>
                <a href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
