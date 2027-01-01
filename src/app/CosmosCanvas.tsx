import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Engine } from '../engine/Engine';
import { AdaptiveResolution } from '../render/AdaptiveResolution';
import { CosmosRenderer } from '../render/CosmosRenderer';
import type { PhotoBooth } from '../render/PhotoBooth';
import { presetFor } from '../ui/quality';
import { useUi } from '../ui/store';
import { describe } from './ErrorBoundary';

const HUD_INTERVAL = 0.1;
const isTouch = window.matchMedia('(pointer: coarse)').matches;
const sharpness = (most: number): number => Math.min(window.devicePixelRatio || 1, most);
const START_DPR = sharpness(presetFor(useUi.getState().quality, isTouch).sharpest);

function heapBytes(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory?.usedJSHeapSize ?? null;
}

/** The only per-frame hook in the app: engine, then renderer, then a 10 Hz copy for the HUD. */
function Loop({ engine, booth }: { engine: Engine; booth: PhotoBooth }) {
  const gl = useThree((s) => s.gl);
  const setDpr = useThree((s) => s.setDpr);
  const quality = useUi((s) => s.quality);
  const { detail, sharpest, least } = presetFor(quality, isTouch);
  const renderer = useRef<CosmosRenderer | null>(null);
  const adaptive = useMemo(() => new AdaptiveResolution({ targetFps: isTouch ? 30 : 60, minScale: least, window: 1 }), [least]);
  const hudClock = useRef({ elapsed: 0, frames: 0, fps: 0 });

  useEffect(() => {
    const { fail, setMouseLocked } = useUi.getState();
    const canvas = gl.domElement;
    renderer.current = new CosmosRenderer(gl, engine, detail);
    engine.refreshGround();
    engine.input.onLockChange = setMouseLocked;
    engine.input.onTap = (x, y, double) => {
      const id = renderer.current?.pick(x, y);
      if (id) engine.dispatch({ type: double ? 'goTo' : 'select', id });
    };
    engine.input.attach(canvas);
    gl.debug.onShaderError = (context, program) => {
      const log = context.getProgramInfoLog(program) ?? 'No details were given.';
      console.error('Shader error:', log);
      fail({ message: 'This graphics driver rejected part of the picture.', detail: log, heavy: true });
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      fail({ message: 'The browser lost its graphics context. This can happen when memory runs low or the device wakes from sleep.', heavy: true });
    };
    canvas.addEventListener('webglcontextlost', onLost);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      engine.input.detach();
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [gl, engine, detail]);

  useEffect(() => setDpr(sharpness(sharpest) * adaptive.scale), [setDpr, sharpest, adaptive]);

  // A positive priority hands rendering over to us.
  useFrame((state, delta) => {
    const r = renderer.current;
    if (!r || useUi.getState().fatal) return;
    const ui = useUi.getState();
    try {
      // Resizing clears the canvas, so it has to happen before drawing or the frame shows black.
      if (adaptive.sample(delta)) setDpr(sharpness(sharpest) * adaptive.scale);
      // Ground detail drops along with the resolution.
      if (engine.terrain) engine.terrain.quality = 0.55 + 0.45 * adaptive.scale;
      engine.instant = ui.instant;
      engine.update(delta);
      const { width, height } = state.size;
      booth.run(r, width, height, ui);
      r.render(width, height, ui, delta);
    } catch (error) {
      // Without this the picture would freeze with no word of why.
      console.error(error);
      ui.fail(describe(error));
      return;
    }

    const h = hudClock.current;
    h.elapsed += delta;
    h.frames++;
    if (h.elapsed < HUD_INTERVAL) return;
    const fps = h.frames / h.elapsed;
    h.fps = h.fps === 0 ? fps : h.fps + (fps - h.fps) * 0.2;
    h.elapsed = 0;
    h.frames = 0;
    ui.sync(engine.snapshot(), {
      ...r.stats(),
      fps: h.fps,
      renderScale: adaptive.scale,
      heapBytes: heapBytes(),
    });
  }, 1);

  return null;
}

export function CosmosCanvas({ engine, booth }: { engine: Engine; booth: PhotoBooth }) {
  return (
    <Canvas
      className="view"
      dpr={START_DPR}
      flat
      role="img"
      aria-label="View of space. Use the panels to choose where to go."
      gl={{ logarithmicDepthBuffer: true, antialias: true, powerPreference: 'high-performance' }}
    >
      <Loop engine={engine} booth={booth} />
    </Canvas>
  );
}
