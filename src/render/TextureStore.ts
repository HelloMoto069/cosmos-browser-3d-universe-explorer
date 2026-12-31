import { DataTexture, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import textures from '../../data/textures.json';

export type TextureId = keyof typeof textures;
export const isTextureId = (id: string): id is TextureId => id in textures;
export const textureInfo = (id: TextureId): { widths: number[]; color: string; credit: string; url: string } => textures[id];

interface Entry {
  texture: Texture;
  width: number;
  ready: boolean;
  bytes: number;
}

/** Bytes on the GPU for an RGBA image with mipmaps. */
const imageBytes = (width: number, height: number): number => Math.round(width * height * 4 * (4 / 3));

/** Loads maps when asked for and frees them when released. */
export class TextureStore {
  /** Shown until a map has loaded. */
  readonly blank = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  private readonly loader = new TextureLoader();
  private readonly entries = new Map<TextureId, Entry>();
  private readonly failed = new Set<string>();
  private readonly anisotropy: number;
  private disposed = false;

  constructor(anisotropy: number) {
    this.anisotropy = Math.min(8, anisotropy);
    this.blank.needsUpdate = true;
  }

  /** The best map available now, no wider than `maxWidth`. Starts a load if a better one exists. */
  request(id: TextureId, maxWidth: number): Texture | null {
    const { widths } = textureInfo(id);
    const width = Math.max(...widths.filter((w) => w <= maxWidth), widths[0]!);
    const current = this.entries.get(id);
    if (!current || current.width < width) this.load(id, width);
    return this.entries.get(id)?.ready ? this.entries.get(id)!.texture : null;
  }

  release(id: TextureId): void {
    this.entries.get(id)?.texture.dispose();
    this.entries.delete(id);
  }

  get bytes(): number {
    let sum = 0;
    for (const e of this.entries.values()) sum += e.bytes;
    return sum;
  }

  get count(): number {
    return this.entries.size;
  }

  dispose(): void {
    this.disposed = true;
    for (const id of this.entries.keys()) this.release(id);
    this.blank.dispose();
  }

  private readonly loading = new Set<string>();

  private load(id: TextureId, width: number): void {
    const file = id === 'saturn_ring' ? `${id}.png` : `${id}_${width / 1024}k.jpg`;
    if (this.loading.has(file) || this.failed.has(file)) return;
    this.loading.add(file);
    this.loader.load(
      `${import.meta.env.BASE_URL}textures/${file}`,
      (texture) => {
        this.loading.delete(file);
        const current = this.entries.get(id);
        if (this.disposed || (current && current.width >= width)) {
          texture.dispose();
          return;
        }
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.anisotropy;
        if (id !== 'saturn_ring') texture.wrapS = RepeatWrapping;
        const image = texture.image as { width: number; height: number };
        current?.texture.dispose();
        this.entries.set(id, { texture, width, ready: true, bytes: imageBytes(image.width, image.height) });
      },
      undefined,
      () => {
        // The body keeps its plain average colour.
        this.loading.delete(file);
        this.failed.add(file);
        console.warn(`Could not load map ${file}`);
      },
    );
  }
}
