import { useState } from 'react';
import { currentPlace, linkTo, openPlace } from '../app/link';
import type { Engine } from '../engine/Engine';
import { useUi } from './store';

/** Places kept in this browser, and ways to take the current one elsewhere. */
export function Saved({ engine }: { engine: Engine }) {
  const list = useUi((s) => s.bookmarks);
  const setBookmarks = useUi((s) => s.setBookmarks);
  const setPhoto = useUi((s) => s.setPhoto);
  const say = useUi((s) => s.say);
  const [naming, setNaming] = useState<string | null>(null);
  /** Shown when the browser does not let us use the clipboard. */
  const [link, setLink] = useState<string | null>(null);

  const save = () => {
    const place = currentPlace(engine);
    if (!place) return;
    const { frameName, frameKind, targetName } = engine.snapshot();
    const id = crypto.randomUUID?.() ?? `${Date.now()}`;
    setBookmarks([{ id, name: frameKind === 'ground' ? frameName : targetName, place }, ...list]);
    setNaming(id);
  };
  const copy = async () => {
    const place = currentPlace(engine);
    if (!place) return;
    const url = linkTo(place);
    try {
      await navigator.clipboard.writeText(url);
      setLink(null);
      say({ text: 'Link copied. It opens this exact view.' });
    } catch {
      setLink(url);
    }
  };
  const rename = (id: string, name: string) => {
    setNaming(null);
    if (name.trim()) setBookmarks(useUi.getState().bookmarks.map((b) => (b.id === id ? { ...b, name: name.trim() } : b)));
  };
  const remove = (id: string) => {
    const before = useUi.getState().bookmarks;
    const at = before.findIndex((b) => b.id === id);
    const gone = before[at]!;
    setBookmarks(before.filter((b) => b.id !== id));
    const undo = () => setBookmarks(useUi.getState().bookmarks.toSpliced(at, 0, gone));
    say({ text: `Deleted ${gone.name}.`, action: { label: 'Undo', run: undo } });
  };

  return (
    <>
      <div className="actions">
        <button type="button" className="action" onClick={save}>
          Save place
        </button>
        <button type="button" className="action" onClick={() => void copy()}>
          Copy link
        </button>
        <button type="button" className="action" title="P" onClick={() => setPhoto(true)}>
          Photo mode
        </button>
      </div>
      {link && (
        <label className="link">
          <span>Your browser did not allow copying. Copy the link from here:</span>
          <input type="text" className="search" readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {list.length === 0 ? (
        <p className="note">No saved places yet. A saved place keeps your position, direction and date, and the sandbox if it is on.</p>
      ) : (
        <ul className="saved" aria-label="Saved places">
          {list.map((b) =>
            naming === b.id ? (
              <li key={b.id}>
                <input
                  type="text"
                  className="search"
                  aria-label="Name of this place"
                  maxLength={60}
                  defaultValue={b.name}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => rename(b.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key !== 'Escape') return;
                    e.stopPropagation();
                    setNaming(null);
                  }}
                />
              </li>
            ) : (
              <li key={b.id}>
                <button type="button" className="open" onClick={() => openPlace(engine, b.place)}>
                  {b.name}
                </button>
                <button type="button" aria-label={`Rename ${b.name}`} onClick={() => setNaming(b.id)}>
                  Rename
                </button>
                <button type="button" aria-label={`Delete ${b.name}`} onClick={() => remove(b.id)}>
                  Delete
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      <p className="note">Places are kept in this browser only. Links and saved places open with time at normal speed.</p>
    </>
  );
}
