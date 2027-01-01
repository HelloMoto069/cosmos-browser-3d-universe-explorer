import type { Engine } from '../engine/Engine';
import type { Quality } from './quality';
import { Rows } from './Rows';
import { useUi } from './store';

const QUALITIES: { id: Quality; label: string; note: string }[] = [
  { id: 'auto', label: 'Auto', note: 'Suits your device, and draws less sharply when it gets slow.' },
  { id: 'low', label: 'Low', note: 'Fastest. Plainer clouds and ground, softer picture.' },
  { id: 'medium', label: 'Medium', note: 'Plainer clouds and ground, sharper picture.' },
  { id: 'high', label: 'High', note: 'Everything in full. Needs a good graphics chip.' },
];

const KEYS: [string, string][] = [
  ['Click', 'Select'],
  ['Double-click or G', 'Go there'],
  ['B', 'Descend to the ground'],
  ['V', 'Turn to the selection'],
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
  ['/', 'Search'],
  ['P', 'Photo mode, Esc to leave'],
];
const TOUCH: [string, string][] = [
  ['Tap', 'Select'],
  ['Double-tap', 'Go there'],
  ['Stick', 'Move'],
  ['One finger', 'Look around'],
  ['Twist', 'Roll'],
  ['Pinch or ruler', 'Cruise speed'],
];

export function Settings({ engine }: { engine: Engine }) {
  const locked = useUi((s) => s.mouseLocked);
  const quality = useUi((s) => s.quality);
  const instant = useUi((s) => s.instant);
  const change = useUi((s) => s.set);
  return (
    <>
      <h3 id="quality">Picture quality</h3>
      <div className="segments even" role="group" aria-labelledby="quality">
        {QUALITIES.map((q) => (
          <button key={q.id} type="button" aria-pressed={quality === q.id} onClick={() => change({ quality: q.id })}>
            {q.label}
          </button>
        ))}
      </div>
      <p className="note">{QUALITIES.find((q) => q.id === quality)!.note}</p>
      <label className="switch">
        <input type="checkbox" checked={instant} onChange={(e) => change({ instant: e.target.checked })} />
        <span>
          <strong>Jump instead of flying</strong>
          <span>Go to takes you there at once. Descending still moves.</span>
        </span>
      </label>
      <h3>Controls</h3>
      <div className="for-mouse">
        <Rows rows={KEYS} />
        <button type="button" className="action" onClick={() => engine.input.toggleLock()}>
          {locked ? 'Release mouse' : 'Lock mouse'}
        </button>
      </div>
      <div className="for-touch">
        <Rows rows={TOUCH} />
      </div>
      <p className="note">
        <a href={`${import.meta.env.BASE_URL}data/LICENSES.txt`} target="_blank" rel="noreferrer">
          Licences of the data
        </a>
      </p>
    </>
  );
}
