export interface AdaptiveOptions {
  targetFps: number;
  minScale: number;
  /** Seconds averaged before each decision. */
  window: number;
}

/**
 * Lowers render scale when frames are slow and cautiously raises it again.
 * Vsync hides spare GPU time, so a raise is a trial: if it fails, the next one waits longer.
 */
export class AdaptiveResolution {
  scale = 1;
  private elapsed = 0;
  private frames = 0;
  private goodFor = 0;
  private patience = 6;
  private trial = false;
  private readonly options: AdaptiveOptions;

  constructor(options: AdaptiveOptions) {
    this.options = options;
  }

  /** Returns true when `scale` changed. */
  sample(frameSeconds: number): boolean {
    // A very long frame is a hidden tab or a load, not rendering cost.
    if (frameSeconds > 0.5) {
      this.elapsed = 0;
      this.frames = 0;
      return false;
    }
    this.elapsed += frameSeconds;
    this.frames++;
    if (this.elapsed < this.options.window) return false;

    const fps = this.frames / this.elapsed;
    const span = this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    const { targetFps, minScale } = this.options;

    if (fps < targetFps * 0.88) {
      this.goodFor = 0;
      if (this.trial) this.patience = Math.min(120, this.patience * 2);
      this.trial = false;
      return this.setScale(Math.max(minScale, this.scale * 0.85));
    }
    this.goodFor += span;
    if (this.scale < 1 && fps > targetFps * 0.95 && this.goodFor >= this.patience) {
      this.goodFor = 0;
      this.trial = true;
      return this.setScale(Math.min(1, this.scale / 0.85));
    }
    return false;
  }

  private setScale(next: number): boolean {
    const changed = Math.abs(next - this.scale) > 1e-3;
    this.scale = next;
    return changed;
  }
}
