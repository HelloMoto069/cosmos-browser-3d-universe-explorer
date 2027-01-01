import type { Data3DTexture, Scene, WebGLRenderer } from 'three';
import type { Engine } from '../../engine/Engine';
import { rotateInverse } from '../../engine/core/quatd';
import { length, vec3 } from '../../engine/core/vec3d';
import { PARSEC } from '../../engine/core/units';
import type { ResourceTracker } from '../ResourceTracker';
import type { FrameView, Marker } from '../view';
import { BlackHoleView } from './BlackHoleView';
import { NebulaeView } from './NebulaeView';
import { PulsarView } from './PulsarView';
import type { Pose } from './SkyCapture';

/** Names show for what is selected, looks this large in pixels, or lies within this many parsecs. */
const NAMED_AT = 22;
const NAMED_WITHIN = 25;
const PICK_REACH = 14;

/** Our galaxy's black hole, pulsars and nebulae. Also draws the sandbox's black hole. */
export class SpecialView {
  private readonly hole: BlackHoleView;
  private readonly pulsars: PulsarView;
  private readonly nebulae: NebulaeView;
  private readonly background: Scene;
  private readonly at = vec3();

  constructor(background: Scene, main: Scene, engine: Engine, resources: ResourceTracker, detail: 'low' | 'high') {
    this.background = background;
    this.nebulae = new NebulaeView(background, engine.specials, engine.seed, resources, detail);
    this.hole = new BlackHoleView(background, resources, detail);
    this.pulsars = new PulsarView(main, engine.specials, resources);
  }

  /** Run last, since the black hole takes a picture of all that is behind it. */
  update(gl: WebGLRenderer, engine: Engine, view: FrameView, clouds: Data3DTexture | null, pose: Pose, seconds: number): void {
    this.nebulae.update(gl, engine, view, clouds, seconds);
    this.pulsars.update(engine, view, seconds);
    const both: Pose = (renderer, facing) => {
      pose(renderer, facing);
      this.nebulae.hideAround(facing !== null);
    };
    this.hole.update(gl, this.background, engine, view, clouds, both, seconds);
  }

  markers(engine: Engine, view: FrameView): Marker[] {
    return engine.specials.map((s): Marker => {
      const r = engine.relative(this.at, s.frame, s.position);
      const distance = length(r);
      const p = rotateInverse(r, engine.camera.orientation, r);
      const ahead = p.z < 0;
      const nebula = s.size !== null;
      const pixels = nebula ? this.nebulae.pixelsOf(s.id) : (s.radius / Math.max(distance, 1)) * view.focal;
      const close = nebula ? pixels > NAMED_AT : distance < NAMED_WITHIN * PARSEC;
      return {
        id: s.id,
        name: s.name,
        kind: 'special',
        rank: 3.5,
        x: ahead ? view.width / 2 - (p.x / p.z) * view.focal : 0,
        y: ahead ? view.height / 2 + (p.y / p.z) * view.focal : 0,
        distance,
        // A nebula does not hide what lies behind it.
        pixelRadius: nebula ? 0 : pixels,
        show: ahead && (close || s.id === engine.targetId),
        reach: nebula ? Math.min(40, Math.max(PICK_REACH, pixels * 0.5)) : PICK_REACH,
      };
    });
  }
}
