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

export type PanelId = 'places' | 'controls' | 'debug';

interface UiState extends DisplayOptions {
  /** Null until the first frame has been drawn. */
  hud: EngineSnapshot | null;
  perf: PerfSnapshot | null;
  panel: PanelId | null;
  infoOpen: boolean;
  mouseLocked: boolean;
  fatal: string | null;
  /** Called about ten times a second, never per frame. */
  sync: (hud: EngineSnapshot, perf: PerfSnapshot) => void;
  togglePanel: (panel: PanelId) => void;
  toggleInfo: () => void;
  setDisplay: (options: Partial<DisplayOptions>) => void;
  setMouseLocked: (locked: boolean) => void;
  fail: (message: string) => void;
}

const startsWide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;

export const useUi = create<UiState>()((set) => ({
  hud: null,
  perf: null,
  orbits: true,
  labels: true,
  panel: startsWide ? 'places' : null,
  infoOpen: startsWide,
  mouseLocked: false,
  fatal: null,
  sync: (hud, perf) => set({ hud, perf }),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  toggleInfo: () => set((s) => ({ infoOpen: !s.infoOpen })),
  setDisplay: (options) => set(options),
  setMouseLocked: (mouseLocked) => set({ mouseLocked }),
  fail: (fatal) => set({ fatal }),
}));
