import { useEffect, useState } from 'react';
import { Engine } from '../engine/Engine';
import { Hud } from '../ui/Hud';
import { InfoCard } from '../ui/InfoCard';
import { Panels } from '../ui/Panels';
import { useUi } from '../ui/store';
import { TouchStick } from '../ui/TouchStick';
import { workerGenerate } from './background';
import { CosmosCanvas } from './CosmosCanvas';
import { loadHeights } from './loadHeights';
import { loadStars } from './loadStars';
import { ErrorScreen, LoadingScreen } from './Screens';

const UNIVERSE_SEED = 'cosmos-1';
const WORLD = new URLSearchParams(window.location.search).get('scene') === 'test' ? 'test' : 'solar';

function hasWebGL2(): boolean {
  const context = document.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return context !== null;
}

export function App() {
  const [supported] = useState(hasWebGL2);
  const [engine] = useState(() => new Engine(UNIVERSE_SEED, Date.now, WORLD, workerGenerate(), loadHeights));
  const ready = useUi((s) => s.hud !== null);
  const fatal = useUi((s) => s.fatal);

  // For trying things out while developing.
  if (import.meta.env.DEV) Object.assign(window, { engine });

  useEffect(() => {
    if (!supported || !engine.solar) return;
    const { setStars } = useUi.getState();
    loadStars().then(
      (catalog) => {
        engine.addStars(catalog);
        setStars('ready');
      },
      (error: unknown) => {
        console.warn('Could not load the stars:', error);
        setStars('failed');
      },
    );
  }, [engine, supported]);

  if (!supported) {
    return (
      <ErrorScreen message="Cosmos needs WebGL 2. Turn on hardware acceleration in your browser settings, or try an up-to-date browser." />
    );
  }
  if (fatal) return <ErrorScreen message={fatal} />;
  return (
    <>
      <CosmosCanvas engine={engine} />
      <header className="brand">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="4" />
          <ellipse cx="16" cy="16" rx="14" ry="5.5" transform="rotate(-28 16 16)" />
        </svg>
        <h1>Cosmos</h1>
      </header>
      <InfoCard engine={engine} />
      <Panels engine={engine} />
      <TouchStick engine={engine} />
      <Hud engine={engine} />
      {!ready && <LoadingScreen />}
    </>
  );
}
