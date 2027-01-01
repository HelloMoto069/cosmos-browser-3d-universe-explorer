import type { Quatd } from './core/quatd';
import type { Vec3d } from './core/vec3d';
import { MAX_UNIX_MS, MIN_UNIX_MS } from './sim/clock';
import { STANDS } from './sandbox';

/**
 * Goes up whenever the same seed would make different stars, planets, galaxies or ground. A link
 * from another version still opens, but what is generated there may have changed.
 */
export const GENERATOR_VERSION = 1;

/** A view that can be returned to: where, which way, when, and what stood in for the Sun. */
export interface Place {
  version: number;
  /** Id of the frame the camera is in. Its position is in that frame's units. */
  frame: string;
  position: Vec3d;
  orientation: Quatd;
  target: string;
  unixMs: number;
  paused: boolean;
  /** Log10 of the cruise speed in m/s. */
  logSpeed: number;
  /** What stands where the Sun was, and the date of the swap. */
  sandbox: { stand: string; since: number } | null;
}

/** True when a place cannot be found before the star file has loaded. */
export const needsStars = ({ frame, target }: Place): boolean => /^system:\d/.test(frame) || frame.startsWith('star:') || target.startsWith('star:');

/** As short as a number can be written while keeping it to a millimetre, or to what 64 bits hold. */
function short(value: number, metresPerUnit: number): string {
  const places = Math.min(20, Math.max(0, Math.ceil(Math.log10(metresPerUnit * 1e3))));
  return String(Number(value.toFixed(places)));
}

/** A place as text for the end of a link, or to keep. */
export function writePlace(p: Place, metresPerUnit: number): string {
  const { x, y, z } = p.position;
  const q = p.orientation;
  const parts: [string, string][] = [
    ['v', String(p.version)],
    ['in', p.frame],
    ['at', [x, y, z].map((n) => short(n, metresPerUnit)).join(',')],
    ['look', [q.x, q.y, q.z, q.w].map((n) => String(Number(n.toFixed(7)))).join(',')],
    ['to', p.target],
    ['t', String(Math.round(p.unixMs))],
    ['go', String(Number(p.logSpeed.toFixed(2)))],
  ];
  if (p.paused) parts.push(['still', '1']);
  if (p.sandbox) parts.push(['sun', p.sandbox.stand], ['since', String(Math.round(p.sandbox.since))]);
  return parts.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',').replace(/%3A/g, ':').replace(/%2F/g, '/')}`).join('&');
}

/** Farthest coordinate accepted, in any unit. No frame comes near it. */
const FARTHEST = 1e16;

/** Reads what `writePlace` wrote. Links come from anywhere, so anything odd gives null. */
export function readPlace(text: string): Place | null {
  const fields = new URLSearchParams(text);
  const numbers = (key: string, count: number): number[] | null => {
    const list = (fields.get(key) ?? '').split(',').map((s) => (s.trim() === '' ? NaN : Number(s)));
    return list.length === count && list.every((n) => Number.isFinite(n) && Math.abs(n) <= FARTHEST) ? list : null;
  };
  /** Dates reach further than any coordinate. */
  const date = (key: string): number | null => {
    const s = fields.get(key);
    const ms = s ? Number(s) : NaN;
    return ms >= MIN_UNIX_MS && ms <= MAX_UNIX_MS ? ms : null;
  };
  const id = (key: string): string | null => {
    const s = fields.get(key);
    return s && /^[\w:#/.-]{1,120}$/.test(s) ? s : null;
  };
  const version = numbers('v', 1)?.[0];
  const [frame, target, position, look, unixMs, speed] = [id('in'), id('to'), numbers('at', 3), numbers('look', 4), date('t'), numbers('go', 1)];
  if (version === undefined || !frame || !target || !position || !look || unixMs === null || !speed) return null;
  const size = Math.hypot(...look);
  if (!(size > 0.5 && size < 2)) return null;
  const stand = fields.get('sun');
  const since = date('since');
  if (stand !== null && (since === null || !STANDS.some((s) => s.id === stand))) return null;
  const [x, y, z] = position as [number, number, number];
  const [a, b, c, d] = look.map((n) => n / size) as [number, number, number, number];
  return {
    version,
    frame,
    position: { x, y, z },
    orientation: { x: a, y: b, z: c, w: d },
    target,
    unixMs,
    paused: fields.get('still') === '1',
    logSpeed: speed[0]!,
    sandbox: stand === null ? null : { stand, since: since! },
  };
}
