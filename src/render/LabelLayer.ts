import type { Body } from '../engine/solarSystem';
import type { BodyView, FrameView } from './view';

interface Label {
  element: HTMLSpanElement;
  width: number;
  shown: boolean;
  /** Screen box while shown, for picking. */
  x: number;
  y: number;
}

const HEIGHT = 18;
const RANK = { star: 1, planet: 2, moon: 3 } as const;
const PICK_REACH = 16;
/** Interface parts that names must not run under, and how often to look where they are. */
const UI_PARTS = '.info header, .info-body, .panel, .panels, .hud';
const UI_CHECK_FRAMES = 20;

/**
 * Body names as page text, moved directly each frame without React. Names that would overlap a more
 * important one are hidden. The body list offers the same names to keyboards and screen readers.
 */
export class LabelLayer {
  private readonly root = document.createElement('div');
  private readonly labels: Label[];
  private blocked: DOMRect[] = [];
  private frame = 0;

  constructor(host: HTMLElement, bodies: Body[]) {
    this.root.className = 'labels';
    this.root.setAttribute('aria-hidden', 'true');
    this.labels = bodies.map((b) => {
      const element = document.createElement('span');
      element.textContent = b.name;
      element.dataset.kind = b.kind;
      this.root.append(element);
      return { element, width: 0, shown: false, x: 0, y: 0 };
    });
    host.append(this.root);
    for (const l of this.labels) l.width = l.element.offsetWidth + 6;
  }

  update(view: FrameView, targetId: string, show: boolean): void {
    this.root.hidden = !show;
    if (!show) return;
    if (this.frame++ % UI_CHECK_FRAMES === 0) {
      this.blocked = Array.from(document.querySelectorAll(UI_PARTS), (e) => e.getBoundingClientRect());
    }
    const order = view.bodies
      .map((v, i) => ({ v, label: this.labels[i]!, rank: v.body.id === targetId ? 0 : RANK[v.body.kind] }))
      .toSorted((a, b) => a.rank - b.rank || a.v.distance - b.v.distance);
    const taken: Label[] = [];
    for (const { v, label, rank } of order) {
      const x = v.x - label.width / 2;
      const y = v.y + Math.max(7, v.pixelRadius + 6);
      let visible =
        v.ahead &&
        (rank === 0 || v.separation > 0.9) &&
        v.pixelRadius < view.height * 0.22 &&
        x > -label.width && x < view.width && y > 0 && y < view.height &&
        !covered(v, view) &&
        !this.blocked.some(
          (b) => x < b.right && x + label.width > b.left && y < b.bottom && y + HEIGHT > b.top,
        );
      visible &&= !taken.some(
        (t) => x < t.x + t.width && x + label.width > t.x && y < t.y + HEIGHT && y + HEIGHT > t.y,
      );
      label.x = x;
      label.y = y;
      if (visible) {
        taken.push(label);
        label.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
      if (label.shown !== visible) {
        label.shown = visible;
        label.element.classList.toggle('shown', visible);
      }
      label.element.classList.toggle('target', rank === 0);
    }
  }

  /** The body at a screen point: nearest disc first, then names and small bodies close by. */
  pick(view: FrameView, x: number, y: number): string | null {
    let best: { id: string; score: number } | null = null;
    view.bodies.forEach((v, i) => {
      if (!v.ahead || covered(v, view)) return;
      const l = this.labels[i]!;
      const onLabel = l.shown && !this.root.hidden && x >= l.x && x <= l.x + l.width && y >= l.y - 4 && y <= l.y + HEIGHT + 4;
      const away = Math.hypot(v.x - x, v.y - y) - v.pixelRadius;
      if (!onLabel && away > (v.separation > 0.5 ? PICK_REACH : 0)) return;
      const score = onLabel ? -1 : Math.max(0, away) + v.distance * 1e-30;
      if (!best || score < best.score) best = { id: v.body.id, score };
    });
    return (best as { id: string } | null)?.id ?? null;
  }

  dispose(): void {
    this.root.remove();
  }
}

/** True when a nearer body's disc hides this body's centre. */
const covered = (v: BodyView, view: FrameView): boolean =>
  view.bodies.some(
    (o) =>
      o !== v && o.ahead && o.distance < v.distance && o.pixelRadius > 4 &&
      Math.hypot(o.x - v.x, o.y - v.y) < o.pixelRadius,
  );
