interface Disposable {
  dispose(): void;
}

/**
 * Owns the GPU resources of one part of the scene. Disposing it frees them all.
 * Byte counts are our own estimate, because browsers do not report GPU memory.
 */
export class ResourceTracker {
  private readonly items = new Map<Disposable, number>();
  private total = 0;

  add<T extends Disposable>(item: T, bytes = 0): T {
    this.total += bytes - (this.items.get(item) ?? 0);
    this.items.set(item, bytes);
    return item;
  }

  /** Frees one resource before the rest. */
  remove(item: Disposable): void {
    if (!this.items.has(item)) return;
    this.total -= this.items.get(item)!;
    this.items.delete(item);
    item.dispose();
  }

  get bytes(): number {
    return this.total;
  }

  get count(): number {
    return this.items.size;
  }

  dispose(): void {
    for (const item of this.items.keys()) item.dispose();
    this.items.clear();
    this.total = 0;
  }
}
