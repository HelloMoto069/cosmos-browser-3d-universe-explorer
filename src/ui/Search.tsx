import { useMemo } from 'react';
import type { Engine } from '../engine/Engine';
import { findPlaces } from '../engine/search';
import { useUi } from './store';

/** One box that finds planets, moons, stars, special objects and generated places nearby. */
export function SearchBox({ engine }: { engine: Engine }) {
  const query = useUi((s) => s.query);
  const setQuery = useUi((s) => s.setQuery);
  return (
    <input
      type="text"
      className="search"
      aria-label="Find a place"
      placeholder="Find Titan, Sirius, M42, HIP 87937"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="search"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          const first = findPlaces(engine, query, 1)[0];
          if (first) engine.dispatch({ type: 'select', id: first.id });
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          document.querySelector<HTMLButtonElement>('.found button')?.focus();
        } else if (e.key === 'Escape' && query) {
          // The first Esc clears the box. A second one closes the panel.
          e.stopPropagation();
          setQuery('');
        }
      }}
    />
  );
}

export function SearchResults({ engine, query }: { engine: Engine; query: string }) {
  const stars = useUi((s) => s.stars);
  const target = useUi((s) => s.hud?.targetId);
  const found = useMemo(() => {
    void stars;
    return findPlaces(engine, query);
    // oxlint-disable-next-line react/memo-dependencies -- the star file adds results when it arrives
  }, [engine, query, stars]);
  return (
    <>
      <p className="note" role="status">
        {found.length === 0 ? 'Nothing with that name.' : `${found.length} found`}
        {stars === 'loading' && ' Stars are still loading.'}
      </p>
      <ul className="stars found" onKeyDown={moveFocus}>
        {found.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              aria-current={target === f.id}
              aria-describedby={`found-${f.id}`}
              onClick={() => engine.dispatch({ type: 'select', id: f.id })}
              onDoubleClick={() => engine.dispatch({ type: 'goTo', id: f.id })}
            >
              {f.name}
            </button>
            <span id={`found-${f.id}`}>
              {f.kind}
              {!f.real && ', procedural'}
            </span>
          </li>
        ))}
      </ul>
      <p className="note">Generated stars and galaxies can only be found while you are near them.</p>
    </>
  );
}

/** Arrow keys go through the results, and up from the first one back to the box. */
function moveFocus(e: React.KeyboardEvent<HTMLUListElement>): void {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  e.preventDefault();
  const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
  const next = buttons.indexOf(document.activeElement as HTMLButtonElement) + step;
  if (next < 0) document.querySelector<HTMLInputElement>('.search')?.focus();
  else buttons[next]?.focus();
}
