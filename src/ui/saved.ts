/** What the browser remembers between visits. Nothing leaves this computer. */

export interface Bookmark {
  id: string;
  name: string;
  /** As written by `writePlace`. */
  place: string;
}

const PLACES = 'cosmos.places';
const SETTINGS = 'cosmos.settings';
const MOST = 200;

/** Storage can be full, switched off or filled with something else. All read as "nothing there". */
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const isBookmark = (b: unknown): b is Bookmark =>
  typeof b === 'object' && b !== null && (['id', 'name', 'place'] as const).every((k) => typeof (b as Record<string, unknown>)[k] === 'string');

export function readBookmarks(): Bookmark[] {
  const list = read(PLACES);
  return Array.isArray(list) ? list.filter(isBookmark).slice(0, MOST) : [];
}
/** False when the browser refused. */
export const writeBookmarks = (list: Bookmark[]): boolean => write(PLACES, list.slice(0, MOST));

export function readSettings(): Record<string, unknown> {
  const s = read(SETTINGS);
  return typeof s === 'object' && s !== null && !Array.isArray(s) ? (s as Record<string, unknown>) : {};
}
export const writeSettings = (settings: Record<string, unknown>): boolean => write(SETTINGS, settings);
