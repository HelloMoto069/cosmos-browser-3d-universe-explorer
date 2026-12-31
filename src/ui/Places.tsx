import { useMemo, useState } from 'react';
import type { Engine } from '../engine/Engine';
import type { Body } from '../engine/solarSystem';
import type { StarCatalog } from '../engine/stars/catalog';
import { starId } from '../engine/stars/starSystems';
import { useUi } from './store';

/** The list of places: the Solar System, or the stars. */
export function Places({ engine, bodies }: { engine: Engine; bodies: Body[] }) {
  const group = useUi((s) => s.placeGroup);
  const setGroup = useUi((s) => s.setPlaceGroup);
  return (
    <>
      <div className="segments" role="group" aria-label="Kind of place">
        <button type="button" aria-pressed={group === 'solar'} onClick={() => setGroup('solar')}>
          Solar System
        </button>
        <button type="button" aria-pressed={group === 'stars'} onClick={() => setGroup('stars')}>
          Stars
        </button>
      </div>
      {group === 'solar' ? <Bodies engine={engine} bodies={bodies} /> : <Stars engine={engine} />}
      <Display />
    </>
  );
}

function Entry({ engine, id, name }: { engine: Engine; id: string; name: string }) {
  const current = useUi((s) => s.hud?.targetId === id);
  return (
    <button
      type="button"
      aria-current={current}
      onClick={() => engine.dispatch({ type: 'select', id })}
      onDoubleClick={() => engine.dispatch({ type: 'goTo', id })}
    >
      {name}
    </button>
  );
}

function Bodies({ engine, bodies }: { engine: Engine; bodies: Body[] }) {
  return (
    <ul className="bodies">
      {bodies
        .filter((b) => b.kind !== 'moon')
        .map((b) => {
          const moons = bodies.filter((m) => m.parent === b && m.kind === 'moon');
          return (
            <li key={b.id}>
              <Entry engine={engine} id={b.id} name={b.name} />
              {moons.length > 0 && (
                <ul>
                  {moons.map((m) => (
                    <li key={m.id}>
                      <Entry engine={engine} id={m.id} name={m.name} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
    </ul>
  );
}

function Stars({ engine }: { engine: Engine }) {
  const status = useUi((s) => s.stars);
  if (status === 'loading') return <p className="note">Loading the star catalogue…</p>;
  if (status === 'failed' || !engine.catalog) {
    return <p className="note">The star catalogue could not be loaded. Reload the page to try again. The Solar System still works.</p>;
  }
  return <StarList engine={engine} catalog={engine.catalog} />;
}

const LISTED = 14;

function StarList({ engine, catalog }: { engine: Engine; catalog: StarCatalog }) {
  const [query, setQuery] = useState('');
  const { nearest, brightest } = useMemo(() => {
    const named = Object.keys(catalog.text.names).map(Number).filter((i) => i !== 0 && catalog.hasDistance(i));
    return {
      // Star numbers already run from brightest to dimmest as seen from Earth.
      brightest: named.toSorted((a, b) => a - b).slice(0, LISTED),
      nearest: named.toSorted((a, b) => catalog.distance(a) - catalog.distance(b)).slice(0, LISTED),
    };
  }, [catalog]);
  const matches = useMemo(() => catalog.search(query), [catalog, query]);
  const list = (indices: number[]) => (
    <ul className="stars">
      {indices.map((i) => (
        <li key={i}>
          <Entry engine={engine} id={starId(i)} name={catalog.name(i)} />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <input
        type="text"
        className="search"
        aria-label="Find a star"
        placeholder="Sirius, Alpha Ori, HIP 87937"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim() ? (
        matches.length > 0 ? list(matches.map((m) => m.index)) : <p className="note">No star with that name in the catalogue.</p>
      ) : (
        <>
          <h3>Nearest with a name</h3>
          {list(nearest)}
          <h3>Brightest from Earth</h3>
          {list(brightest)}
        </>
      )}
      <p className="note">{(catalog.count - 1).toLocaleString('en')} real stars. No planets are shown around them yet.</p>
    </>
  );
}

function Display() {
  const { orbits, labels, constellations, faintest, setDisplay } = useUi();
  const toggles = [
    ['Orbits', 'orbits', orbits],
    ['Names', 'labels', labels],
    ['Constellations', 'constellations', constellations],
  ] as const;
  return (
    <div className="display">
      <div className="switches">
        {toggles.map(([label, key, on]) => (
          <label key={key} className="switch">
            <input type="checkbox" checked={on} onChange={(e) => setDisplay({ [key]: e.target.checked })} />
            <strong>{label}</strong>
          </label>
        ))}
      </div>
      <label className="faintest">
        <span>Stars shown to magnitude {faintest.toFixed(1)}</span>
        <input
          type="range"
          min="2"
          max="10"
          step="0.5"
          value={faintest}
          onChange={(e) => setDisplay({ faintest: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}
