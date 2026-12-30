import { create } from 'zustand';
import type { EngineSnapshot } from '../engine/Engine';
import type { RenderStats } from '../render/CosmosRenderer';

export interface PerfSnapshot extends RenderStats {
  fps: number;
  renderScale: number;
  /** Null where the browser does not report it. */
  heapBytes: number | null;
}

export type PanelId = 'sites' | 'controls' | 'debug';

interface UiState {
  /** Null until the first frame has been drawn. */
  hud: EngineSnapshot | null;
  perf: PerfSnapshot | null;
  panel: PanelId | null;
  mouseLocked: boolean;
  fatal: string | null;
  /** Called about ten times a second, never per frame. */
  sync: (hud: EngineSnapshot, perf: PerfSnapshot) => void;
  togglePanel: (panel: PanelId) => void;
  setMouseLocked: (locked: boolean) => void;
  fail: (message: string) => void;
}

const startsWide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;

export const useUi = create<UiState>()((set) => ({
  hud: null,
  perf: null,
  panel: startsWide ? 'sites' : null,
  mouseLocked: false,
  fatal: null,
  sync: (hud, perf) => set({ hud, perf }),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  setMouseLocked: (mouseLocked) => set({ mouseLocked }),
  fail: (fatal) => set({ fatal }),
}));
