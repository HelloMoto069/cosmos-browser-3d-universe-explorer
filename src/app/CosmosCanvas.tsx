import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Engine } from '../engine/Engine';
import { AdaptiveResolution } from '../render/AdaptiveResolution';
import { CosmosRenderer } from '../render/CosmosRenderer';
import { useUi } from '../ui/store';

const HUD_INTERVAL = 0.1;
const isTouch = window.matchMedia('(pointer: coarse)').matches;
const BASE_DPR = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2);

function heapBytes(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory?.usedJSHeapSize ?? null;
}

/** The only per-frame hook in the app: engine, then renderer, then a 10 Hz copy for the HUD. */
function Loop({ engine }: { engine: Engine }) {
  const gl = useThree((s) => s.gl);
  const setDpr = useThree((s) => s.setDpr);
  const renderer = useRef<CosmosRenderer | null>(null);
  const adaptive = useMemo(
    () => new AdaptiveResolution({ targetFps: isTouch ? 30 : 60, minScale: 0.5, window: 1 }),
    [],
  );
  const hudClock = useRef({ elapsed: 0, frames: 0, fps: 0 });

  useEffect(() => {
    const { fail, setMouseLocked } = useUi.getState();
    const canvas = gl.domElement;
    renderer.current = new CosmosRenderer(gl, engine, isTouch ? 'low' : 'high');
    engine.input.onLockChange = setMouseLocked;
    engine.input.onTap = (x, y, double) => {
      const id = renderer.current?.pick(x, y);
      if (id) engine.dispatch({ type: double ? 'goTo' : 'select', id });
    };
    engine.input.attach(canvas);
    gl.debug.onShaderError = (context, program) => {
      const log = context.getProgramInfoLog(program) ?? 'no details';
      console.error('Shader error:', log);
      fail(`This graphics driver rejected a shader. ${log}`);
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      fail('The browser lost its graphics context. This can happen when memory runs low.');
    };
    canvas.addEventListener('webglcontextlost', onLost);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      engine.input.detach();
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [gl, engine]);

  // A positive priority hands rendering over to us.
  useFrame((state, delta) => {
    const r = renderer.current;
    if (!r) return;
    // Resizing clears the canvas, so it has to happen before drawing or the frame shows black.
    if (adaptive.sample(delta)) setDpr(BASE_DPR * adaptive.scale);
    // Ground detail drops along with the resolution.
    if (engine.terrain) engine.terrain.quality = 0.55 + 0.45 * adaptive.scale;
    engine.update(delta);
    r.render(state.size.width, state.size.height, useUi.getState(), delta);

    const h = hudClock.current;
    h.elapsed += delta;
    h.frames++;
    if (h.elapsed < HUD_INTERVAL) return;
    const fps = h.frames / h.elapsed;
    h.fps = h.fps === 0 ? fps : h.fps + (fps - h.fps) * 0.2;
    h.elapsed = 0;
    h.frames = 0;
    useUi.getState().sync(engine.snapshot(), {
      ...r.stats(),
      fps: h.fps,
      renderScale: adaptive.scale,
      heapBytes: heapBytes(),
    });
  }, 1);

  return null;
}

export function CosmosCanvas({ engine }: { engine: Engine }) {
  return (
    <Canvas
      className="view"
      dpr={BASE_DPR}
      flat
      gl={{ logarithmicDepthBuffer: true, antialias: true, powerPreference: 'high-performance' }}
    >
      <Loop engine={engine} />
    </Canvas>
  );
}
