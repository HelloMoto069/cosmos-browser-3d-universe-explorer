import { useMemo, useState } from 'react';
import type { Engine } from '../engine/Engine';
import { MEGAPARSEC } from '../engine/core/units';
import { distance } from '../engine/core/vec3d';
import { galaxyId, galaxyName } from '../engine/deepSpace';
import type { Body } from '../engine/solarSystem';
import type { StarCatalog } from '../engine/stars/catalog';
import { starId } from '../engine/stars/starSystems';
import { useUi } from './store';

/** The list of places: the Solar System, real stars, special objects, or what is generated. */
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
        <button type="button" aria-pressed={group === 'special'} onClick={() => setGroup('special')}>
          Special
        </button>
        <button type="button" aria-pressed={group === 'galaxy'} onClick={() => setGroup('galaxy')}>
          Galaxies
        </button>
      </div>
      {group === 'solar' && <Bodies engine={engine} bodies={bodies} />}
      {group === 'stars' && <Stars engine={engine} />}
      {group === 'special' && <Specials engine={engine} />}
      {group === 'galaxy' && <Generated engine={engine} />}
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

const KINDS = [
  ['blackHole', 'Black hole'],
  ['pulsar', 'Pulsars'],
  ['nebula', 'Nebulae'],
] as const;

function Specials({ engine }: { engine: Engine }) {
  return (
    <>
      {KINDS.map(([kind, title]) => (
        <section key={kind}>
          <h3>{title}</h3>
          <ul className="stars">
            {engine.specials
              .filter((s) => s.data.kind === kind)
              .map((s) => (
                <li key={s.id}>
                  <Entry engine={engine} id={s.id} name={s.name} />
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className="note">Real places in the Milky Way. What they look like up close is generated.</p>
    </>
  );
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
      <p className="note">{(catalog.count - 1).toLocaleString('en')} real stars. Any planets around them are procedural.</p>
    </>
  );
}

const NEIGHBOURS = 10;

/** Generated places near the camera. Refreshed on demand, since the camera may be moving fast. */
function Generated({ engine }: { engine: Engine }) {
  const deep = engine.deep!;
  // Changes about once a second while the panel is open. The lists read live engine state.
  const tick = useUi((s) => Math.floor(s.beat / 10));
  const { stars, galaxies, inside } = useMemo(() => {
    void tick;
    const home = { ...deep.relativeTo(engine.camera, engine.frames.universe, MEGAPARSEC) };
    return {
      inside: deep.current.name,
      stars: deep.neighbours(engine.camera, NEIGHBOURS).map((n) => ({ id: n.id, name: deep.nameOf(n.id) })),
      galaxies: deep.field
        .map((e) => ({ id: galaxyId(e.key), name: galaxyName(e.seed), distance: distance(e.position, home) }))
        .toSorted((a, b) => a.distance - b.distance)
        .slice(0, NEIGHBOURS),
    };
    // oxlint-disable-next-line react/memo-dependencies -- see above
  }, [deep, engine, tick]);
  const list = (items: { id: string; name: string }[]) => (
    <ul className="stars">
      {items.map((i) => (
        <li key={i.id}>
          <Entry engine={engine} id={i.id} name={i.name} />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <ul className="stars">
        <li>
          <Entry engine={engine} id={galaxyId('mw')} name="Milky Way" />
        </li>
      </ul>
      <h3>Procedural stars nearest to you</h3>
      {stars.length > 0 ? list(stars) : <p className="note">None close by.</p>}
      <h3>Procedural galaxies nearest to you</h3>
      {list(galaxies)}
      <p className="note">
        These are generated, not real. Stars shown belong to {inside === 'Milky Way' ? 'the Milky Way' : inside}. Other
        galaxies appear once you leave the Milky Way. Real neighbours such as Andromeda are not included.
      </p>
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
