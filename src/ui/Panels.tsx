import type { Engine } from '../engine/Engine';
import { Places } from './Places';
import { Rows } from './Rows';
import { Sandbox } from './Sandbox';
import { Saved } from './Saved';
import { Settings } from './Settings';
import { formatMB, formatStep } from './format';
import { useUi, type PanelId } from './store';

const TABS: { id: PanelId; label: string }[] = [
  { id: 'places', label: 'Places' },
  { id: 'saved', label: 'Saved' },
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'settings', label: 'Settings' },
  { id: 'debug', label: 'Debug' },
];

/** Tabs that make no sense in the test scene. */
const SPACE_ONLY = new Set<PanelId>(['saved', 'sandbox']);

export function Panels({ engine, retryStars }: { engine: Engine; retryStars: () => void }) {
  const panel = useUi((s) => s.panel);
  const toggle = useUi((s) => s.togglePanel);
  return (
    <aside className="panels">
      <nav aria-label="Panels">
        {TABS.filter((t) => engine.solar || !SPACE_ONLY.has(t.id)).map((t) => (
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
          {panel === 'places' && (engine.solar ? <Places engine={engine} bodies={engine.solar.bodies} retryStars={retryStars} /> : <Sites engine={engine} />)}
          {panel === 'saved' && engine.solar && <Saved engine={engine} />}
          {panel === 'sandbox' && engine.solar && <Sandbox engine={engine} />}
          {panel === 'settings' && <Settings engine={engine} />}
          {panel === 'debug' && <Debug />}
        </section>
      )}
    </aside>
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
        ['Ground patches', hud.terrain?.solid ? `${n(hud.terrain.loaded)} loaded, ${n(hud.terrain.waiting)} waiting` : 'None'],
        ['Reference frame', `${hud.frameName} (${hud.frameKind})`],
        ['Position step, 64-bit', formatStep(hud.step64)],
        ['Position step, 32-bit', formatStep(hud.step32)],
      ]}
    />
  );
}
