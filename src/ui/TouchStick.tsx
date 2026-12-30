import { useRef, type PointerEvent } from 'react';
import type { Engine } from '../engine/Engine';

const REACH = 44;

/** Moves the knob through a ref and writes straight to the engine, so dragging never re-renders. */
export function TouchStick({ engine }: { engine: Engine }) {
  const knob = useRef<HTMLSpanElement>(null);
  const active = useRef<number | null>(null);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (active.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - box.left - box.width / 2) / REACH;
    let y = (e.clientY - box.top - box.height / 2) / REACH;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    if (knob.current) knob.current.style.transform = `translate(${x * REACH}px, ${y * REACH}px)`;
    engine.input.setStick(x, -y);
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (active.current !== e.pointerId) return;
    active.current = null;
    if (knob.current) knob.current.style.transform = '';
    engine.input.setStick(0, 0);
  };

  return (
    <div
      className="stick for-touch"
      role="presentation"
      onPointerDown={(e) => {
        if (active.current !== null) return;
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <span ref={knob} />
    </div>
  );
}
