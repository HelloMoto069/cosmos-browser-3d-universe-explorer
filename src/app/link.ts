import type { Engine } from '../engine/Engine';
import { readPlace, writePlace, GENERATOR_VERSION } from '../engine/place';
import { useUi } from '../ui/store';

/** The current view as text, or null in the test scene. */
export function currentPlace(engine: Engine): string | null {
  const place = engine.place();
  return place && writePlace(place, engine.camera.frame.metresPerUnit);
}

/** A full address. The part after # is never sent to a server. */
export const linkTo = (place: string): string => `${window.location.href.split('#')[0]}#${place}`;

/** Goes to a place written as text. Says so if the text makes no sense. */
export function openPlace(engine: Engine, text: string): void {
  const place = engine.solar && readPlace(text);
  if (place) engine.dispatch({ type: 'restore', place });
  else useUi.getState().say({ text: 'That link is damaged, so its place could not be opened.' });
}

/** Opens the place in the address bar, now and whenever it changes. Returns a way to stop. */
export function watchAddress(engine: Engine): () => void {
  const { say } = useUi.getState();
  engine.onRestored = (place, found) => {
    if (!found) say({ text: 'That place could not be found.' });
    else if (place.version !== GENERATOR_VERSION) say({ text: 'This place was saved with another version of Cosmos. Generated stars, planets and ground may have changed.' });
  };
  const open = () => {
    const text = window.location.hash.slice(1);
    if (!text) return;
    // Flying on would make the address wrong, so it is used once and cleared.
    window.history.replaceState(null, '', window.location.href.split('#')[0]);
    openPlace(engine, text);
  };
  open();
  window.addEventListener('hashchange', open);
  return () => window.removeEventListener('hashchange', open);
}
