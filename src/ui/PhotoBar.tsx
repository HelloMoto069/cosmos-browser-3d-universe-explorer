import { useState } from 'react';
import type { Engine } from '../engine/Engine';
import type { PhotoBooth } from '../render/PhotoBooth';
import { formatDate } from './format';
import { useUi } from './store';

const touch = window.matchMedia('(pointer: coarse)').matches;
/** Pixels along the longer side. Phones run out of memory on the largest. */
const SIZES: [string, number | null][] = [['As on screen', null], ['2560 px', 2560], ...(touch ? [] : ([['3840 px (4K)', 3840]] as [string, number][]))];

const today = (): string => new Date().toISOString().slice(0, 10);
const fileName = (place: string): string => `cosmos-${place.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${today()}.png`;

/** Replaces the whole interface while taking pictures. The view can still be moved. */
export function PhotoBar({ engine, booth }: { engine: Engine; booth: PhotoBooth }) {
  const set = useUi((s) => s.set);
  const setPhoto = useUi((s) => s.setPhoto);
  const say = useUi((s) => s.say);
  const labels = useUi((s) => s.labels);
  const orbits = useUi((s) => s.orbits);
  const [size, setSize] = useState(0);
  const [caption, setCaption] = useState(true);
  const [busy, setBusy] = useState(false);

  const take = async () => {
    setBusy(true);
    try {
      const { frameName, unixMs, sandbox } = engine.snapshot();
      const lines = [
        `${frameName}, ${formatDate(unixMs).day}${sandbox ? ', sandbox' : ''}`,
        'Made with Cosmos. Parts are generated. Some maps: Solar System Scope, CC BY 4.0',
      ];
      const blob = await booth.take({ longest: SIZES[size]![1], caption: caption ? lines : [] });
      await keep(blob, fileName(frameName));
      say({ text: 'Picture saved.' });
    } catch (error) {
      // Closing the share sheet is not a problem.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.warn('Could not take a picture:', error);
      say({ text: 'The picture could not be taken. Try a smaller size.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="photo-bar" role="group" aria-label="Photo mode">
      <button type="button" className="action" disabled={busy} onClick={() => void take()}>
        {busy ? 'Saving…' : 'Take picture'}
      </button>
      <label>
        <span className="hidden">Size</span>
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {SIZES.map(([label], i) => (
            <option key={label} value={i}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={labels} onChange={(e) => set({ labels: e.target.checked })} /> Names
      </label>
      <label>
        <input type="checkbox" checked={orbits} onChange={(e) => set({ orbits: e.target.checked })} /> Orbits
      </label>
      <label>
        <input type="checkbox" checked={caption} onChange={(e) => setCaption(e.target.checked)} /> Caption
      </label>
      <button type="button" className="action" onClick={() => setPhoto(false)}>
        Done
      </button>
    </div>
  );
}

/** On a phone the share sheet can put it among the photos. Elsewhere it is downloaded. */
async function keep(blob: Blob, name: string): Promise<void> {
  const files = [new File([blob], name, { type: blob.type })];
  if (touch && navigator.canShare?.({ files })) {
    try {
      return await navigator.share({ files });
    } catch (error) {
      // Refused when drawing took too long after the tap. Downloading still works.
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') throw error;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
