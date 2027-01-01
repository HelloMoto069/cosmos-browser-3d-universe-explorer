export type Quality = 'auto' | 'low' | 'medium' | 'high';

export interface Preset {
  /** Size of pictures and maps, steps in clouds and light, and ground detail. */
  detail: 'low' | 'high';
  /** Most device pixels drawn per CSS pixel, each way. */
  sharpest: number;
  /** How far sharpness may drop to keep the picture smooth. */
  least: number;
}

const PRESETS: Record<Exclude<Quality, 'auto'>, Preset> = {
  low: { detail: 'low', sharpest: 1, least: 0.5 },
  medium: { detail: 'low', sharpest: 1.5, least: 0.6 },
  high: { detail: 'high', sharpest: 2, least: 0.7 },
};

/** Auto starts from what suits the kind of device, and gives up more sharpness before it gets slow. */
export const presetFor = (quality: Quality, touch: boolean): Preset =>
  quality === 'auto' ? { ...PRESETS[touch ? 'medium' : 'high'], least: 0.5 } : PRESETS[quality];

export const isQuality = (v: unknown): v is Quality => v === 'auto' || (typeof v === 'string' && v in PRESETS);
