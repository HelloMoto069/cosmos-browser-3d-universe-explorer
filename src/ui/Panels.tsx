import type { ReactNode } from 'react';
import type { Engine } from '../engine/Engine';
import type { Body } from '../engine/solarSystem';
import { formatMB, formatStep } from './format';
import { useUi, type PanelId } from './store';

const TABS: { id: PanelId; label: string }[] = [
  { id: 'places', label: 'Places' },
  { id: 'controls', label: 'Controls' },
  { id: 'debug', label: 'Debug' },
];

export function Panels({ engine }: { engine: Engine }) {
  const panel = useUi((s) => s.panel);
  const toggle = useUi((s) => s.togglePanel);
  return (
    <aside className="panels">
      <nav aria-label="Panels">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-expanded={panel === t.id}
            aria-controls="panel"
            onClick={() => toggle(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {panel && (
        <section id="panel" className="panel" aria-label={TABS.find((t) => t.id === panel)?.label}>
          {panel === 'places' && (engine.solar ? <Bodies engine={engine} bodies={engine.solar.bodies} /> : <Sites engine={engine} />)}
          {panel === 'controls' && <Controls engine={engine} />}
          {panel === 'debug' && <Debug />}
        </section>
      )}
    </aside>
  );
}

function Bodies({ engine, bodies }: { engine: Engine; bodies: Body[] }) {
  const target = useUi((s) => s.hud?.targetId);
  const orbits = useUi((s) => s.orbits);
  const labels = useUi((s) => s.labels);
  const setDisplay = useUi((s) => s.setDisplay);
  const button = (b: Body) => (
    <button
      type="button"
      aria-current={target === b.id}
      onClick={() => engine.dispatch({ type: 'select', id: b.id })}
      onDoubleClick={() => engine.dispatch({ type: 'goTo', id: b.id })}
    >
      {b.name}
    </button>
  );
  return (
    <>
      <ul className="bodies">
        {bodies
          .filter((b) => b.kind !== 'moon')
          .map((b) => {
            const moons = bodies.filter((m) => m.parent === b && m.kind === 'moon');
            return (
              <li key={b.id}>
                {button(b)}
                {moons.length > 0 && (
                  <ul>
                    {moons.map((m) => (
                      <li key={m.id}>{button(m)}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
      </ul>
      <div className="switches">
        <label className="switch">
          <input type="checkbox" checked={orbits} onChange={(e) => setDisplay({ orbits: e.target.checked })} />
          <strong>Orbits</strong>
        </label>
        <label className="switch">
          <input type="checkbox" checked={labels} onChange={(e) => setDisplay({ labels: e.target.checked })} />
          <strong>Names</strong>
        </label>
      </div>
      <p className="note">
        Sizes, distances and positions are real. The background stars are procedural placeholders until Phase 3.
      </p>
    </>
  );
}

function Sites({ engine }: { engine: Engine }) {
  const target = useUi((s) => s.hud?.targetId);
  const naive = useUi((s) => s.hud?.naive ?? false);
  return (
    <>
      <ul className="sites">
        {engine.test!.sites.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              aria-current={target === s.id}
              onClick={() => engine.dispatch({ type: 'goTo', id: s.id })}
            >
              <strong>{s.name}</strong>
              <span>{s.description}</span>
            </button>
          </li>
        ))}
      </ul>
      <label className="switch">
        <input
          type="checkbox"
          checked={!naive}
          onChange={(e) => engine.dispatch({ type: 'setNaive', enabled: !e.target.checked })}
        />
        <span>
          <strong>Floating origin</strong>
          <span>Turn off to see 32-bit positions fail at 1 AU</span>
        </span>
      </label>
      <p className="note">
        These are test shapes, not real objects. The background stars are procedural placeholders.
      </p>
    </>
  );
}

const KEYS: [string, string][] = [
  ['Click', 'Select'],
  ['Double-click or G', 'Go there'],
  ['Drag', 'Look around'],
  ['W A S D', 'Forward, left, back, right'],
  ['R / F', 'Up / down'],
  ['Q / E', 'Roll'],
  ['Scroll or − / =', 'Cruise speed'],
  ['Shift', '10× boost'],
  ['X', 'Full stop'],
  ['Space', 'Pause time'],
  [', / .', 'Slower / faster time'],
  ['Backspace', 'Reverse time'],
  ['L', 'Lock mouse, Esc to release'],
];
const TOUCH: [string, string][] = [
  ['Tap', 'Select'],
  ['Double-tap', 'Go there'],
  ['Stick', 'Move'],
  ['One finger', 'Look around'],
  ['Twist', 'Roll'],
  ['Pinch or ruler', 'Cruise speed'],
];

function Controls({ engine }: { engine: Engine }) {
  const locked = useUi((s) => s.mouseLocked);
  return (
    <>
      <div className="for-mouse">
        <Rows rows={KEYS} />
        <button type="button" className="action" onClick={() => engine.input.toggleLock()}>
          {locked ? 'Release mouse' : 'Lock mouse'}
        </button>
      </div>
      <div className="for-touch">
        <Rows rows={TOUCH} />
      </div>
    </>
  );
}

function Debug() {
  const perf = useUi((s) => s.perf);
  const hud = useUi((s) => s.hud);
  if (!perf || !hud) return null;
  const n = (v: number) => v.toLocaleString('en-GB');
  return (
    <Rows
      rows={[
        ['Frames per second', perf.fps.toFixed(0)],
        ['Draw calls', n(perf.drawCalls)],
        ['Triangles', n(perf.triangles)],
        ['Geometries / textures', `${perf.geometries} / ${perf.textures}`],
        ['GPU memory (estimate)', formatMB(perf.gpuBytes)],
        ['JS heap', perf.heapBytes === null ? 'Not reported' : formatMB(perf.heapBytes)],
        ['Render scale', `${Math.round(perf.renderScale * 100)}%`],
        ['Reference frame', `${hud.frameName} (${hud.frameKind})`],
        ['Position step, 64-bit', formatStep(hud.step64)],
        ['Position step, 32-bit', formatStep(hud.step32)],
      ]}
    />
  );
}

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="rows">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
