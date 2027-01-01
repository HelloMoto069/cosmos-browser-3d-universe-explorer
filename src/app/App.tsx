import { useCallback, useEffect, useState } from 'react';
import { Engine } from '../engine/Engine';
import { PhotoBooth } from '../render/PhotoBooth';
import { Hud } from '../ui/Hud';
import { InfoCard } from '../ui/InfoCard';
import { Arrivals, Notices } from '../ui/Notices';
import { Panels } from '../ui/Panels';
import { PhotoBar } from '../ui/PhotoBar';
import { useUi } from '../ui/store';
import { TouchStick } from '../ui/TouchStick';
import { workerGenerate } from './background';
import { CosmosCanvas } from './CosmosCanvas';
import { currentPlace, watchAddress } from './link';
import { loadHeights } from './loadHeights';
import { loadStars } from './loadStars';
import { ErrorScreen, LoadingScreen, Mark } from './Screens';

const UNIVERSE_SEED = 'cosmos-1';
const WORLD = new URLSearchParams(window.location.search).get('scene') === 'test' ? 'test' : 'solar';

function hasWebGL2(): boolean {
  const context = document.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return context !== null;
}

/** Everything else works while the stars load, or without them. */
function getStars(engine: Engine): void {
  const { setStars, say } = useUi.getState();
  setStars('loading');
  loadStars().then(
    (catalog) => {
      engine.addStars(catalog);
      setStars('ready');
    },
    (error: unknown) => {
      console.warn('Could not load the stars:', error);
      engine.starsFailed();
      setStars('failed');
      say({ text: 'The real stars did not load.', action: { label: 'Try again', run: () => getStars(engine) } });
    },
  );
}

/** Keys that work on the interface rather than the camera. */
function onKey(e: KeyboardEvent): void {
  const ui = useUi.getState();
  const { target } = e;
  const typing = target instanceof HTMLInputElement && target.type === 'text';
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (ui.photo) ui.setPhoto(false);
    else if (ui.panel) ui.togglePanel(ui.panel);
  } else if (typing || !ui.hud || WORLD === 'test') return;
  else if (e.key === '/') {
    e.preventDefault();
    ui.startSearch();
  } else if (e.code === 'KeyP' && !e.repeat) ui.setPhoto(!ui.photo);
}

export function App() {
  const [supported] = useState(hasWebGL2);
  const [engine] = useState(() => new Engine(UNIVERSE_SEED, Date.now, WORLD, workerGenerate(), loadHeights));
  const [booth] = useState(() => new PhotoBooth());
  const ready = useUi((s) => s.hud !== null);
  const fatal = useUi((s) => s.fatal);
  const photo = useUi((s) => s.photo);

  // For trying things out while developing.
  if (import.meta.env.DEV) Object.assign(window, { engine });

  const retryStars = useCallback(() => getStars(engine), [engine]);

  useEffect(() => {
    if (supported && engine.solar) getStars(engine);
  }, [engine, supported]);
  useEffect(() => (supported ? watchAddress(engine) : undefined), [engine, supported]);
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!supported) {
    return (
      <ErrorScreen
        failure={{ message: 'Cosmos needs WebGL 2. Turn on hardware acceleration in your browser settings, or try an up-to-date browser.' }}
      />
    );
  }
  if (fatal) {
    const keepPlace = (lighter: boolean) => {
      if (lighter) useUi.getState().set({ quality: 'low' });
      // After a fault in the app, the place itself may be the cause.
      const place = fatal.heavy ? currentPlace(engine) : null;
      if (place) window.history.replaceState(null, '', `#${place}`);
    };
    return <ErrorScreen failure={fatal} onReload={keepPlace} />;
  }
  return (
    <>
      <CosmosCanvas engine={engine} booth={booth} />
      {photo ? (
        <PhotoBar engine={engine} booth={booth} />
      ) : (
        <>
          <header className="brand">
            <Mark />
            <h1>Cosmos</h1>
          </header>
          <InfoCard engine={engine} />
          <Panels engine={engine} retryStars={retryStars} />
          <Hud engine={engine} />
        </>
      )}
      <TouchStick engine={engine} />
      <Notices />
      <Arrivals />
      {!ready && <LoadingScreen />}
    </>
  );
}
