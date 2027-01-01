import type { ReactNode } from 'react';
import type { Engine } from '../engine/Engine';
import { yearOf } from '../engine/sim/clock';
import { starIndex } from '../engine/stars/starSystems';
import { isTextureId } from '../render/TextureStore';
import { describe, factsFor, generatedParts, notesFor, sourcesFor, standFacts } from './facts';
import { madeUpFacts, PLANET_NAMES } from './madeUpFacts';
import { STAR_SOURCES, starFacts } from './starFacts';
import { specialFacts } from './specialFacts';
import { useUi } from './store';

export function InfoCard({ engine }: { engine: Engine }) {
  const targetId = useUi((s) => s.hud?.targetId);
  // Distances change with the date, so this follows the 10 Hz snapshot while open.
  const unixMs = useUi((s) => (s.infoOpen ? (s.hud?.unixMs ?? 0) : 0));
  if (!engine.solar || !targetId) return null;

  const special = engine.special(targetId);
  if (special) {
    const f = specialFacts(special);
    return (
      <Card engine={engine} name={special.name} subtitle={f.subtitle} notes={f.notes} sources={f.sources}>
        <p className="tags">
          <span className="tag">Real data</span>
        </p>
        <Rows rows={f.measured} />
        <p className="tags">
          <span className="tag">Procedural</span>
        </p>
        <Rows rows={f.generated} />
      </Card>
    );
  }

  const made = madeUpFacts(engine, targetId);
  if (made) {
    return (
      <Card engine={engine} name={made.name} subtitle={made.subtitle} notes={made.notes} sources={made.sources}>
        {made.measured.length > 0 && (
          <>
            <p className="tags">
              <span className="tag">Real data</span>
            </p>
            <Rows rows={made.measured} />
          </>
        )}
        <p className="tags">
          <span className="tag">Procedural</span>
        </p>
        <Rows rows={made.generated} />
        <PlanetList engine={engine} id={targetId} />
      </Card>
    );
  }

  const star = starIndex(targetId);
  if (star && engine.catalog) {
    const f = starFacts(engine.catalog, star, yearOf(unixMs));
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
        <PlanetList engine={engine} id={targetId} tagged />
      </Card>
    );
  }

  const body = engine.solar.body(targetId);
  const { sandbox } = engine.solar;
  if (sandbox && body.kind === 'star') {
    const f = standFacts(sandbox.stand);
    return (
      <Card engine={engine} name={body.name} subtitle="In place of the Sun" notes={f.notes} sources={f.sources}>
        <p className="tags">
          <span className="tag">Sandbox</span>
        </p>
        <Rows rows={f.rows} />
      </Card>
    );
  }
  return (
    <Card engine={engine} name={body.name} subtitle={describe(body)} notes={notesFor(body)} sources={sourcesFor(body)}>
      <p className="tags">
        <span className="tag">Real data</span>
        {sandbox && <span className="tag">Sandbox orbit</span>}
        {!isTextureId(body.id) && <span className="tag">Placeholder surface</span>}
      </p>
      <Rows rows={factsFor(body, sandbox)} />
      {body.kind !== 'star' && (
        <>
          <p className="tags">
            <span className="tag">Procedural</span>
          </p>
          <Rows rows={generatedParts(body)} />
        </>
      )}
    </Card>
  );
}

/** The generated planets of a star, as places to go. */
function PlanetList({ engine, id, tagged = false }: { engine: Engine; id: string; tagged?: boolean }) {
  const planets = engine.star(id)?.planets ?? [];
  if (planets.length === 0) return null;
  return (
    <>
      {tagged && (
        <p className="tags">
          <span className="tag">Procedural</span>
        </p>
      )}
      <ul className="stars planets" aria-label="Planets">
        {planets.map((p, i) => (
          <li key={p.id}>
            <button type="button" title={PLANET_NAMES[p.plan.type]} onClick={() => engine.dispatch({ type: 'select', id: p.id })}>
              Planet {i + 1}
            </button>
          </li>
        ))}
      </ul>
    </>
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
  const id = useUi((s) => s.hud?.targetId);
  const reachable = useUi((s) => s.hud?.distance !== null);
  return (
    <section className="info" aria-label="Selected object">
      <header>
        <button type="button" className="info-title" aria-expanded={open} onClick={toggle}>
          <h2>{name}</h2>
          <span>{subtitle}</span>
        </button>
        {reachable ? (
          <div className="actions">
            <button type="button" className="action" disabled={travelling} onClick={() => engine.dispatch({ type: 'goTo' })}>
              {travelling ? 'Travelling…' : 'Go to'}
            </button>
            {id && engine.canDescend(id) && !travelling && (
              <button type="button" className="action" title="Fly down to the ground" onClick={() => engine.dispatch({ type: 'descend' })}>
                Descend
              </button>
            )}
          </div>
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
          {sources.length > 0 && (
            <ul className="sources">
              {sources.map(([label, url]) => (
                <li key={label}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          )}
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
