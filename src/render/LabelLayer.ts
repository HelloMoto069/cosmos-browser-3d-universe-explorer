import type { FrameView, Marker } from './view';

interface Label {
  element: HTMLSpanElement;
  name: string;
  width: number;
  shown: boolean;
  /** Screen box while shown, for picking. */
  x: number;
  y: number;
}

type Size = Pick<FrameView, 'width' | 'height'>;

const HEIGHT = 18;
/** Interface parts that names must not run under, and how often to look where they are. */
const UI_PARTS = '.info header, .info-body, .panel, .panels, .hud, .photo-bar';
const UI_CHECK_FRAMES = 20;

/**
 * Names as page text, moved directly each frame without React. Names that would overlap a more
 * important one are hidden. The lists offer the same names to keyboards and screen readers.
 */
export class LabelLayer {
  private readonly root = document.createElement('div');
  /** Made when a name is first shown, then reused. */
  private readonly labels = new Map<string, Label>();
  private markers: Marker[] = [];
  private blocked: DOMRect[] = [];
  private frame = 0;

  constructor(host: HTMLElement) {
    this.root.className = 'labels';
    this.root.setAttribute('aria-hidden', 'true');
    host.append(this.root);
  }

  update(markers: Marker[], view: Size, targetId: string, show: boolean): void {
    this.markers = markers;
    this.root.hidden = !show;
    if (!show) return;
    if (this.frame++ % UI_CHECK_FRAMES === 0) {
      this.blocked = Array.from(document.querySelectorAll(UI_PARTS), (e) => e.getBoundingClientRect());
    }
    const rank = (m: Marker) => (m.id === targetId ? 0 : m.rank);
    const discs = markers.filter((m) => m.pixelRadius > 4);
    const taken: Label[] = [];
    const seen = new Set<string>();
    for (const m of markers.toSorted((a, b) => rank(a) - rank(b) || a.distance - b.distance)) {
      if (!m.show && !this.labels.get(m.id)?.shown) continue;
      const label = this.label(m);
      seen.add(m.id);
      const x = m.x - label.width / 2;
      const y = m.y + Math.max(7, m.pixelRadius + 6);
      const overlaps = (l: number, t: number, r: number, b: number) =>
        x < r && x + label.width > l && y < b && y + HEIGHT > t;
      const visible =
        m.show &&
        m.pixelRadius < view.height * 0.22 &&
        overlaps(0, 0, view.width, view.height) &&
        !covered(m, discs) &&
        !this.blocked.some((b) => overlaps(b.left, b.top, b.right, b.bottom)) &&
        !taken.some((t) => overlaps(t.x, t.y, t.x + t.width, t.y + HEIGHT));
      label.x = x;
      label.y = y;
      if (visible) {
        taken.push(label);
        label.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
      this.reveal(label, visible);
      label.element.classList.toggle('target', m.id === targetId);
    }
    for (const [id, label] of this.labels) if (!seen.has(id)) this.reveal(label, false);
  }

  /** The named thing at a screen point: its name or disc first, then anything close by. */
  pick(x: number, y: number): string | null {
    const discs = this.markers.filter((m) => m.pixelRadius > 4);
    let best = Infinity;
    let id: string | null = null;
    for (const m of this.markers) {
      const inView = m.show || m.pixelRadius > 1;
      if (!inView || covered(m, discs)) continue;
      const l = this.labels.get(m.id);
      const onLabel =
        l?.shown && !this.root.hidden && x >= l.x && x <= l.x + l.width && y >= l.y - 4 && y <= l.y + HEIGHT + 4;
      const away = Math.hypot(m.x - x, m.y - y) - m.pixelRadius;
      if (!onLabel && away > m.reach) continue;
      // The nearest wins when several discs lie under the pointer.
      const score = onLabel ? -1 : Math.max(0, away) + m.distance * 1e-30;
      if (score < best) [best, id] = [score, m.id];
    }
    return id;
  }

  /** Writes the names now on screen into a picture. */
  draw(c: CanvasRenderingContext2D, scale: number): void {
    c.save();
    c.scale(scale, scale);
    c.textBaseline = 'middle';
    c.shadowColor = '#020308';
    c.shadowBlur = 4 * scale;
    for (const l of this.labels.values()) {
      if (!l.shown) continue;
      const style = getComputedStyle(l.element);
      c.font = `${style.fontSize} ${style.fontFamily}`;
      c.fillStyle = style.color;
      c.fillText(l.name, l.x, l.y + HEIGHT / 2);
    }
    c.restore();
  }

  /** True when a body's disc is in front of the point, so nothing behind it can be picked. */
  blocks(x: number, y: number): boolean {
    return this.markers.some((m) => m.pixelRadius > 1 && Math.hypot(m.x - x, m.y - y) < m.pixelRadius);
  }

  dispose(): void {
    this.root.remove();
  }

  private label(m: Marker): Label {
    let label = this.labels.get(m.id);
    if (!label) {
      const element = document.createElement('span');
      element.textContent = m.name;
      element.dataset.kind = m.rank === 4 ? 'far-star' : m.kind;
      this.root.append(element);
      label = { element, name: m.name, width: element.offsetWidth + 6, shown: false, x: 0, y: 0 };
      this.labels.set(m.id, label);
    }
    if (label.name !== m.name) {
      label.name = m.name;
      label.element.textContent = m.name;
      label.width = label.element.offsetWidth + 6;
    }
    return label;
  }

  private reveal(label: Label, visible: boolean): void {
    if (label.shown === visible) return;
    label.shown = visible;
    label.element.classList.toggle('shown', visible);
  }
}

/** True when a nearer disc hides this thing's centre. */
const covered = (m: Marker, discs: Marker[]): boolean =>
  discs.some((o) => o !== m && o.distance < m.distance && Math.hypot(o.x - m.x, o.y - m.y) < o.pixelRadius);
