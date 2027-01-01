import { create } from 'zustand';
import type { EngineSnapshot } from '../engine/Engine';
import type { RenderStats } from '../render/CosmosRenderer';
import type { DisplayOptions } from '../render/view';
import { isQuality, type Quality } from './quality';
import { readBookmarks, readSettings, writeBookmarks, writeSettings, type Bookmark } from './saved';

export interface PerfSnapshot extends RenderStats {
  fps: number;
  renderScale: number;
  /** Null where the browser does not report it. */
  heapBytes: number | null;
}

export type PanelId = 'places' | 'saved' | 'sandbox' | 'settings' | 'debug';
export type PlaceGroup = 'solar' | 'stars' | 'special' | 'galaxy';

/** A short message that goes away by itself. */
export interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

/** What stopped the app, and what may help. */
export interface Failure {
  message: string;
  /** Technical text for a bug report. */
  detail?: string;
  /** True when drawing less may avoid it. */
  heavy?: boolean;
}

/** Kept between visits. */
interface Settings extends DisplayOptions {
  quality: Quality;
  /** Jump to places instead of flying there. */
  instant: boolean;
}

interface UiState extends Settings {
  /** Null until the first frame has been drawn. */
  hud: EngineSnapshot | null;
  /** Counts HUD updates, for lists that refresh more slowly. */
  beat: number;
  perf: PerfSnapshot | null;
  panel: PanelId | null;
  infoOpen: boolean;
  placeGroup: PlaceGroup;
  /** What is typed in the search box. */
  query: string;
  bookmarks: Bookmark[];
  /** Everything but the view is hidden, ready for a picture. */
  photo: boolean;
  notice: Notice | null;
  /** Progress of the star file. */
  stars: 'loading' | 'ready' | 'failed';
  mouseLocked: boolean;
  fatal: Failure | null;
  /** Called about ten times a second, never per frame. */
  sync: (hud: EngineSnapshot, perf: PerfSnapshot) => void;
  togglePanel: (panel: PanelId) => void;
  toggleInfo: () => void;
  setPlaceGroup: (placeGroup: PlaceGroup) => void;
  setQuery: (query: string) => void;
  /** Opens the list of places with the cursor in the search box. */
  startSearch: () => void;
  setBookmarks: (bookmarks: Bookmark[]) => void;
  setPhoto: (photo: boolean) => void;
  say: (notice: Notice | null) => void;
  setStars: (stars: 'loading' | 'ready' | 'failed') => void;
  set: (settings: Partial<Settings>) => void;
  setMouseLocked: (locked: boolean) => void;
  fail: (failure: Failure) => void;
}

const matches = (query: string): boolean => typeof window !== 'undefined' && window.matchMedia(query).matches;
const startsWide = matches('(min-width: 900px)');

const DEFAULTS: Settings = {
  orbits: true,
  labels: true,
  helperLight: true,
  constellations: false,
  // About what the eye sees on a dark night.
  faintest: 6.5,
  quality: 'auto',
  instant: matches('(prefers-reduced-motion: reduce)'),
};

/** Stored settings, where they make sense. */
function restored(): Settings {
  const stored = readSettings();
  const settings = { ...DEFAULTS };
  for (const key of ['orbits', 'labels', 'helperLight', 'constellations', 'instant'] as const) {
    if (typeof stored[key] === 'boolean') settings[key] = stored[key];
  }
  const { faintest, quality } = stored;
  if (typeof faintest === 'number' && faintest >= 2 && faintest <= 10) settings.faintest = faintest;
  if (isQuality(quality)) settings.quality = quality;
  return settings;
}

export const useUi = create<UiState>()((set, get) => ({
  ...restored(),
  hud: null,
  beat: 0,
  perf: null,
  placeGroup: 'solar',
  query: '',
  bookmarks: readBookmarks(),
  photo: false,
  notice: null,
  stars: 'loading',
  panel: startsWide ? 'places' : null,
  infoOpen: startsWide,
  mouseLocked: false,
  fatal: null,
  sync: (hud, perf) => set((s) => ({ hud, perf, beat: s.beat + 1 })),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  toggleInfo: () => set((s) => ({ infoOpen: !s.infoOpen })),
  setPlaceGroup: (placeGroup) => set({ placeGroup, query: '' }),
  setQuery: (query) => set({ query }),
  startSearch: () => {
    set({ panel: 'places', photo: false });
    // The box appears with the panel.
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.search')?.focus());
  },
  setBookmarks: (bookmarks) => {
    set({ bookmarks });
    if (!writeBookmarks(bookmarks)) get().say({ text: 'This browser does not allow saving, so your places will be gone after you close the page.' });
  },
  setPhoto: (photo) => set({ photo }),
  say: (notice) => set({ notice }),
  setStars: (stars) => set({ stars }),
  set: (settings) => {
    set(settings);
    const s = get();
    writeSettings(Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k as keyof Settings]])));
  },
  setMouseLocked: (mouseLocked) => set({ mouseLocked }),
  // The first failure is the cause. Later ones only follow from it.
  fail: (fatal) => set((s) => (s.fatal ? s : { fatal })),
}));
