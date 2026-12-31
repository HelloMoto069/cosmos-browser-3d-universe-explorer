import type { ReactNode } from 'react';
import type { Engine } from '../engine/Engine';
import { starIndex } from '../engine/stars/starSystems';
import { isTextureId } from '../render/TextureStore';
import { describe, factsFor, notesFor, sourcesFor } from './facts';
import { STAR_SOURCES, starFacts } from './starFacts';
import { useUi } from './store';

export function InfoCard({ engine }: { engine: Engine }) {
  const targetId = useUi((s) => s.hud?.targetId);
  // Distances change with the date, so this follows the 10 Hz snapshot while open.
  const unixMs = useUi((s) => (s.infoOpen ? (s.hud?.unixMs ?? 0) : 0));
  if (!engine.solar || !targetId) return null;

  const star = starIndex(targetId);
  if (star && engine.catalog) {
    const f = starFacts(engine.catalog, star, new Date(unixMs).getUTCFullYear());
    return (
      <Card engine={engine} name={engine.catalog.name(star)} subtitle={f.subtitle} notes={f.notes} sources={STAR_SOURCES}>
        <p className="tags">
          <span className="tag">Real data</span>
        </p>
        <Rows rows={f.measured} />
        <p className="tags">
          <span className="tag">Estimated</span>
        </p>
        <Rows rows={f.estimated} />
      </Card>
    );
  }

  const body = engine.solar.body(targetId);
  return (
    <Card engine={engine} name={body.name} subtitle={describe(body)} notes={notesFor(body)} sources={sourcesFor(body)}>
      <p className="tags">
        <span className="tag">Real data</span>
        {!isTextureId(body.id) && <span className="tag">Placeholder surface</span>}
      </p>
      <Rows rows={factsFor(body)} />
    </Card>
  );
}

interface CardProps {
  engine: Engine;
  name: string;
  subtitle: string;
  notes: string[];
  sources: [string, string][];
  children: ReactNode;
}

function Card({ engine, name, subtitle, notes, sources, children }: CardProps) {
  const open = useUi((s) => s.infoOpen);
  const toggle = useUi((s) => s.toggleInfo);
  const travelling = useUi((s) => s.hud?.travelling ?? false);
  const reachable = useUi((s) => s.hud?.distance !== null);
  return (
    <section className="info" aria-label="Selected object">
      <header>
        <button type="button" className="info-title" aria-expanded={open} onClick={toggle}>
          <h2>{name}</h2>
          <span>{subtitle}</span>
        </button>
        {reachable ? (
          <button type="button" className="action" disabled={travelling} onClick={() => engine.dispatch({ type: 'goTo' })}>
            {travelling ? 'Travelling…' : 'Go to'}
          </button>
        ) : (
          <button type="button" className="action" onClick={() => engine.dispatch({ type: 'lookAt' })}>
            Look at
          </button>
        )}
      </header>
      {open && (
        <div className="info-body">
          {children}
          {notes.map((n) => (
            <p key={n} className="note">
              {n}
            </p>
          ))}
          <ul className="sources">
            {sources.map(([label, url]) => (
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

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl className="rows">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
);
