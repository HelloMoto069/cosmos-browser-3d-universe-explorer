import { create } from 'zustand';
import type { EngineSnapshot } from '../engine/Engine';
import type { RenderStats } from '../render/CosmosRenderer';
import type { DisplayOptions } from '../render/view';

export interface PerfSnapshot extends RenderStats {
  fps: number;
  renderScale: number;
  /** Null where the browser does not report it. */
  heapBytes: number | null;
}

export type PanelId = 'places' | 'sandbox' | 'controls' | 'debug';

interface UiState extends DisplayOptions {
  /** Null until the first frame has been drawn. */
  hud: EngineSnapshot | null;
  /** Counts HUD updates, for lists that refresh more slowly. */
  beat: number;
  perf: PerfSnapshot | null;
  panel: PanelId | null;
  infoOpen: boolean;
  placeGroup: 'solar' | 'stars' | 'special' | 'galaxy';
  /** Progress of the star file. */
  stars: 'loading' | 'ready' | 'failed';
  mouseLocked: boolean;
  fatal: string | null;
  /** Called about ten times a second, never per frame. */
  sync: (hud: EngineSnapshot, perf: PerfSnapshot) => void;
  togglePanel: (panel: PanelId) => void;
  toggleInfo: () => void;
  setPlaceGroup: (placeGroup: 'solar' | 'stars' | 'special' | 'galaxy') => void;
  setStars: (stars: 'ready' | 'failed') => void;
  setDisplay: (options: Partial<DisplayOptions>) => void;
  setMouseLocked: (locked: boolean) => void;
  fail: (message: string) => void;
}

const startsWide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;

export const useUi = create<UiState>()((set) => ({
  hud: null,
  beat: 0,
  perf: null,
  orbits: true,
  labels: true,
  helperLight: true,
  constellations: false,
  // About what the eye sees on a dark night.
  faintest: 6.5,
  placeGroup: 'solar',
  stars: 'loading',
  panel: startsWide ? 'places' : null,
  infoOpen: startsWide,
  mouseLocked: false,
  fatal: null,
  sync: (hud, perf) => set((s) => ({ hud, perf, beat: s.beat + 1 })),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  toggleInfo: () => set((s) => ({ infoOpen: !s.infoOpen })),
  setPlaceGroup: (placeGroup) => set({ placeGroup }),
  setStars: (stars) => set({ stars }),
  setDisplay: (options) => set(options),
  setMouseLocked: (mouseLocked) => set({ mouseLocked }),
  fail: (fatal) => set({ fatal }),
}));
