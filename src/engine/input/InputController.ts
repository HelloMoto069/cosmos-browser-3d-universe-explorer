import type { Command } from '../Engine';
import { emptyIntent, type Intent } from './intent';

const LOOK_PER_PIXEL = 0.0024;
const SPEED_PER_WHEEL_PIXEL = 0.0015;
const SPEED_PER_KEY = 0.1;
/** log10(speed) change when a pinch doubles in width. */
const SPEED_PER_PINCH_DOUBLING = 1.5;

/** Movement and time that still count as a tap rather than a drag. */
const TAP_PIXELS = 6;
const TAP_MS = 400;
const DOUBLE_TAP_MS = 350;

const KEY_COMMANDS: Record<string, Command> = {
  KeyX: { type: 'stop' },
  KeyG: { type: 'goTo' },
  KeyB: { type: 'descend' },
  KeyV: { type: 'lookAt' },
  Space: { type: 'togglePause' },
  Comma: { type: 'changeRate', steps: -1 },
  Period: { type: 'changeRate', steps: 1 },
  Backspace: { type: 'reverse' },
};

interface PointerPosition {
  x: number;
  y: number;
}

/** Turns keyboard, mouse and touch events into one Intent. Plain DOM, no React. */
export class InputController {
  onCommand: (command: Command) => void = () => {};
  /** A click or tap that did not drag, in CSS pixels from the element's corner. */
  onTap: (x: number, y: number, double: boolean) => void = () => {};
  onLockChange: (locked: boolean) => void = () => {};

  private element: HTMLElement | null = null;
  private listeners: AbortController | null = null;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, PointerPosition>();
  private readonly intent = emptyIntent();
  private readonly pending = { lookX: 0, lookY: 0, rollDelta: 0, speedDelta: 0 };
  private press: { id: number; x: number; y: number; time: number } | null = null;
  private lastTap = { x: 0, y: 0, time: -Infinity };
  private stickX = 0;
  private stickY = 0;

  attach(element: HTMLElement): void {
    this.detach();
    this.element = element;
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.releaseAll(), { signal });
    element.addEventListener('pointerdown', this.onPointerDown, { signal });
    element.addEventListener('pointermove', this.onPointerMove, { signal });
    element.addEventListener('pointerup', this.onPointerUp, { signal });
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      element.addEventListener(type, (e) => this.pointers.delete(e.pointerId), { signal });
    }
    element.addEventListener('wheel', this.onWheel, { signal, passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    document.addEventListener('pointerlockchange', () => this.onLockChange(this.locked), { signal });
  }

  detach(): void {
    this.listeners?.abort();
    this.listeners = null;
    if (this.locked) document.exitPointerLock();
    this.element = null;
    this.releaseAll();
  }

  /** On-screen stick, each axis -1..1, +Y forward. */
  setStick(x: number, y: number): void {
    this.stickX = x;
    this.stickY = y;
  }

  toggleLock(): void {
    if (this.locked) {
      document.exitPointerLock();
      return;
    }
    // Browsers refuse a new lock for about a second after Esc. Dragging still works then.
    void Promise.resolve(this.element?.requestPointerLock?.()).catch(() => {});
  }

  /** Reads the current intent and clears the accumulated deltas. */
  consume(): Intent {
    const i = this.intent;
    i.moveX = this.axis('KeyD', 'KeyA') + this.stickX;
    i.moveY = this.axis('KeyR', 'KeyF');
    i.moveZ = -(this.axis('KeyW', 'KeyS') + this.stickY);
    i.roll = this.axis('KeyE', 'KeyQ');
    i.boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    Object.assign(i, this.pending);
    this.pending.lookX = 0;
    this.pending.lookY = 0;
    this.pending.rollDelta = 0;
    this.pending.speedDelta = 0;
    return i;
  }

  private get locked(): boolean {
    return this.element !== null && document.pointerLockElement === this.element;
  }

  private axis(positive: string, negative: string): number {
    return (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0);
  }

  private releaseAll(): void {
    this.keys.clear();
    this.pointers.clear();
    this.setStick(0, 0);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Letters typed into a box or used to choose from a list do not move the camera.
    if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type === 'text')) return;
    if (e.code === 'Minus') this.pending.speedDelta -= SPEED_PER_KEY;
    else if (e.code === 'Equal') this.pending.speedDelta += SPEED_PER_KEY;
    else if (e.code === 'KeyL' && !e.repeat) this.toggleLock();
    else if (KEY_COMMANDS[e.code]) {
      // Space belongs to a focused button or checkbox.
      const { target } = e;
      if (e.code === 'Space' && (target instanceof HTMLButtonElement || target instanceof HTMLInputElement)) return;
      e.preventDefault();
      if (!e.repeat || KEY_COMMANDS[e.code]!.type === 'changeRate') this.onCommand(KEY_COMMANDS[e.code]!);
    } else this.keys.add(e.code);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.locked) return;
    this.element?.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger turns the gesture into a pinch or twist.
    this.press =
      this.pointers.size === 1 && e.button === 0
        ? { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp }
        : null;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    const press = this.press;
    this.press = null;
    if (!press || press.id !== e.pointerId || !this.element) return;
    const near = (p: PointerPosition, limit: number) => Math.hypot(e.clientX - p.x, e.clientY - p.y) < limit;
    if (!near(press, TAP_PIXELS) || e.timeStamp - press.time > TAP_MS) return;
    const double = e.timeStamp - this.lastTap.time < DOUBLE_TAP_MS && near(this.lastTap, 30);
    this.lastTap = { x: e.clientX, y: e.clientY, time: double ? -Infinity : e.timeStamp };
    const box = this.element.getBoundingClientRect();
    this.onTap(e.clientX - box.left, e.clientY - box.top, double);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.locked) {
      this.look(e.movementX, e.movementY);
      return;
    }
    const previous = this.pointers.get(e.pointerId);
    if (!previous) return;
    const now = { x: e.clientX, y: e.clientY };
    if (this.press && Math.hypot(now.x - this.press.x, now.y - this.press.y) < TAP_PIXELS) return;
    this.press = null;
    if (this.pointers.size === 1) {
      this.look(now.x - previous.x, now.y - previous.y);
    } else if (this.pointers.size === 2) {
      for (const [id, other] of this.pointers) {
        if (id !== e.pointerId) this.twoFingers(other, previous, now);
      }
    }
    this.pointers.set(e.pointerId, now);
  };

  private look(dx: number, dy: number): void {
    this.pending.lookX += dx * LOOK_PER_PIXEL;
    this.pending.lookY += dy * LOOK_PER_PIXEL;
  }

  private twoFingers(pivot: PointerPosition, from: PointerPosition, to: PointerPosition): void {
    const ax = from.x - pivot.x;
    const ay = from.y - pivot.y;
    const bx = to.x - pivot.x;
    const by = to.y - pivot.y;
    const before = Math.hypot(ax, ay);
    const after = Math.hypot(bx, by);
    if (before < 8 || after < 8) return;
    // The scene follows the fingers, so the camera rolls the opposite way.
    this.pending.rollDelta -= Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    this.pending.speedDelta += Math.log2(after / before) * SPEED_PER_PINCH_DOUBLING;
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 33 : e.deltaY;
    this.pending.speedDelta -= Math.max(-0.5, Math.min(0.5, pixels * SPEED_PER_WHEEL_PIXEL));
  };
}
