import type { CosmosRenderer } from './CosmosRenderer';
import type { DisplayOptions } from './view';

export interface PhotoOptions {
  /** Pixels along the longer side, or null for the size on screen. */
  longest: number | null;
  /** Lines written in the lower left corner. */
  caption: string[];
}

/** Takes pictures between two frames, since that is when the canvas can be read. */
export class PhotoBooth {
  private waiting: { options: PhotoOptions; done: (blob: Blob) => void; failed: (e: unknown) => void } | null = null;

  take(options: PhotoOptions): Promise<Blob> {
    return new Promise((done, failed) => {
      this.waiting?.failed(new Error('Another picture was asked for'));
      this.waiting = { options, done, failed };
    });
  }

  /** Called once per frame, before the normal image is drawn. */
  run(renderer: CosmosRenderer, width: number, height: number, display: DisplayOptions): void {
    const job = this.waiting;
    if (!job) return;
    this.waiting = null;
    try {
      const canvas = renderer.capture(width, height, job.options.longest, display);
      write(canvas, job.options.caption);
      canvas.toBlob((blob) => (blob ? job.done(blob) : job.failed(new Error('The browser could not store the picture'))), 'image/png');
    } catch (error) {
      job.failed(error);
    }
  }
}

function write(canvas: HTMLCanvasElement, lines: string[]): void {
  const c = canvas.getContext('2d')!;
  const size = Math.max(11, Math.round(Math.min(canvas.width, canvas.height) * 0.021));
  c.textBaseline = 'alphabetic';
  c.shadowColor = '#020308';
  c.shadowBlur = size * 0.4;
  lines.toReversed().forEach((line, i) => {
    const first = i === lines.length - 1;
    c.font = `${first ? 500 : 400} ${first ? size : size * 0.78}px ui-sans-serif, 'Avenir Next', 'Segoe UI', Roboto, sans-serif`;
    c.fillStyle = first ? '#e6e9ee' : '#b4bdca';
    c.fillText(line, size * 1.5, canvas.height - size * 1.5 - i * size * 1.35);
  });
}
