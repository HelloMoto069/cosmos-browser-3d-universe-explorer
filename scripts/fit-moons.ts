/**
 * Fits a precessing ellipse to JPL Horizons positions for every moon except our own, and stores it
 * in data/solar-system.json. The dates in tests/fixtures/horizons.json are not used here.
 * Run after fetch-data.ts: npm run data
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { quat, rotateInverse } from '../src/engine/core/quatd';
import type { BodyData, MoonFit } from '../src/engine/sim/bodyData';
import { orbitState, solveFittedMoon } from '../src/engine/sim/ephemeris';
import { DEG } from '../src/engine/sim/kepler';
import { poleOrientation } from '../src/engine/sim/rotation';
import { positions, type Row } from './horizons';

const FILE = 'data/solar-system.json';
const J2000 = 2451545;
const YEAR = 365.25;
const data = JSON.parse(readFileSync(FILE, 'utf8')) as { bodies: BodyData[] };
const byId = new Map(data.bodies.map((b) => [b.id, b]));
const wrap = (deg: number) => deg - 360 * Math.round(deg / 360);

/** Dates get denser towards J2000, so fast precession can be followed outwards without slipping. */
async function sample(body: BodyData, parent: BodyData): Promise<Row[]> {
  const spans: [number, number, number][] = [
    [J2000 - 2 * YEAR, J2000 + 2 * YEAR, 160],
    [J2000 - 25 * YEAR, J2000 + 25 * YEAR, 220],
    [2378497.5, 2469807.5, 420],
  ];
  const sets = await Promise.all(
    spans.map(([from, to, n]) =>
      positions(body.naif, parent.naif, {
        START_TIME: `'JD${from}'`,
        STOP_TIME: `'JD${to}'`,
        STEP_SIZE: `'${n}'`,
      }),
    ),
  );
  return sets.flat();
}

type Params = number[];
const PARAMS = 9;
// L0, L1, L2, e·cos, e·sin, tilt·cos, tilt·sin, apsis rate, node rate; then the swing if used.
const SCALE = [1, 1e-4, 1e-9, 0.01, 0.01, 0.01, 0.01, 1e-4, 1e-4, 1, 1e-4, 10];

const toFit = (p: Params, pole: [number, number], aKm: number): MoonFit => ({
  pole,
  aKm,
  longitude: [p[0]!, p[1]!, p[2]!],
  ...(p.length > PARAMS ? { swing: [p[9]!, p[10]!, p[11]!] } : {}),
  e: [p[3]!, p[4]!],
  tilt: [p[5]!, p[6]!],
  apsisRate: p[7]!,
  nodeRate: p[8]!,
  rmsDeg: 0,
  worstDeg: 0,
});

/** Solves A x = b in place by elimination with pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[pivot]![i]!)) pivot = r;
    [A[i], A[pivot]] = [A[pivot]!, A[i]!];
    [b[i], b[pivot]] = [b[pivot]!, b[i]!];
    for (let r = i + 1; r < n; r++) {
      const f = A[r]![i]! / A[i]![i]!;
      for (let c = i; c < n; c++) A[r]![c]! -= f * A[i]![c]!;
      b[r]! -= f * b[i]!;
    }
  }
  const x = b.slice();
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) x[i]! -= A[i]![c]! * x[c]!;
    x[i]! /= A[i]![i]!;
  }
  return x;
}

async function fitMoon(body: BodyData): Promise<void> {
  const parent = byId.get(body.parent!)!;
  const m = body.moon!;
  let pole: [number, number] = [parent.rotation.ra[0]!, parent.rotation.dec[0]!];
  if (m.pole) pole = [m.pole[0]!, m.pole[1]!];
  // IAU north is the backward-spinning end for Uranus. Its moons follow the spin.
  else if (parent.rotation.pm[1]! < 0) pole = [(pole[0] + 180) % 360, -pole[1]];
  const plane = poleOrientation(quat(), pole[0] * DEG, pole[1] * DEG, 0);
  const rows = await sample(body, parent);
  const unit = rows.map(([jd, x, y, z]) => {
    const r = Math.hypot(x, y, z);
    return { t: jd - J2000, r, x: x / r, y: y / r, z: z / r };
  });
  const aKm = m.a;
  const state = orbitState();

  const residuals = (p: Params, set: typeof unit): number[] => {
    const f = toFit(p, pole, aKm);
    return set.flatMap((s) => {
      solveFittedMoon(state, f, plane, s.t);
      const { x, y, z } = state.position;
      const r = Math.hypot(x, y, z);
      return [x / r - s.x, y / r - s.y, z / r - s.z];
    });
  };
  const rms = (r: number[]) => Math.sqrt(r.reduce((a, v) => a + v * v, 0) / (r.length / 3)) / DEG;

  /** Levenberg–Marquardt on the free parameters. */
  const refine = (start: Params, set: typeof unit, free: number[]): Params => {
    let p = start.slice();
    let r = residuals(p, set);
    let damping = 1e-3;
    for (let step = 0; step < 40; step++) {
      const J = free.map((k) => {
        const q = p.slice();
        const h = SCALE[k]! * 1e-3;
        q[k]! += h;
        return residuals(q, set).map((v, i) => (v - r[i]!) / h);
      });
      const JJ = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i]!, 0)));
      const Jr = J.map((a) => -a.reduce((s, v, i) => s + v * r[i]!, 0));
      let improved = false;
      while (damping < 1e8 && !improved) {
        const A = JJ.map((row, i) => row.map((v, c) => (i === c ? v * (1 + damping) + 1e-30 : v)));
        const dx = solve(A, Jr.slice());
        const q = p.slice();
        free.forEach((k, i) => (q[k]! += dx[i]!));
        const next = residuals(q, set);
        const [before, after] = [rms(r), rms(next)];
        if (after < before) {
          improved = true;
          damping = Math.max(1e-9, damping / 5);
          p = q;
          r = next;
          if (before - after < 1e-7 * before) return p;
        } else damping *= 6;
      }
      if (!improved) break;
    }
    return p;
  };

  // Longitude at J2000 in the reference plane, as a first guess.
  const near = unit.filter((s) => Math.abs(s.t) < 2.1 * YEAR);
  const retrograde = m.inclination > 90;
  const spin = Math.abs(body.rotation.pm[1]!);
  const perDay = (years: number) => (years > 0 ? 360 / (years * YEAR) : 0);
  const first = unit.reduce((a, b) => (Math.abs(b.t) < Math.abs(a.t) ? b : a));
  const local = rotateInverse({ x: 0, y: 0, z: 0 }, plane, first);
  const seen = Math.atan2(local.y, local.x) / DEG;

  let best: Params = [];
  let bestRms = Infinity;
  const s = Math.sin((m.inclination * DEG) / 2);
  for (const apsisSign of [1, -1]) {
    for (const nodeSign of [-1, 1]) {
      const node = nodeSign * perDay(m.nodeYears);
      // Table periapsis periods are measured from the node.
      const apsis = m.apsisYears > 0.05 ? apsisSign * perDay(m.apsisYears) + node : 0;
      for (let trial = 0; trial < (retrograde ? 12 : 4); trial++) {
        const angle = (trial * 360) / (retrograde ? 12 : 4);
        const guess = retrograde ? 2 * angle - seen : seen;
        const rate = retrograde ? spin + 2 * node : spin;
        const p = [guess - rate * first.t, rate, 0, 0, 0, s * Math.cos(angle * DEG), s * Math.sin(angle * DEG), apsis, node];
        const q = refine(p, near, [0, 1, 3, 4, 5, 6]);
        const e = rms(residuals(q, near));
        if (e < bestRms) [bestRms, best] = [e, q];
      }
    }
  }
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const noCurve = [0, 1, 3, 4, 5, 6, 7, 8];
  for (const years of [2.1, 8, 26, 70, 260]) {
    best = refine(best, unit.filter((u) => Math.abs(u.t) < years * YEAR), noCurve);
  }
  const curved = refine(best, unit, all);
  if (rms(residuals(curved, unit)) < 0.8 * rms(residuals(best, unit))) best = curved;

  // Look for one slow swing in longitude and keep it only if it clearly helps.
  let withSwing = best;
  let swingRms = rms(residuals(best, unit));
  for (let years = 8; years < 260; years *= 1.25) {
    for (const phase of [0, 90, 180, 270]) {
      const q = refine([...best, swingRms, 360 / (years * YEAR), phase], unit, [0, 1, 9, 11]);
      const e = rms(residuals(q, unit));
      if (e < swingRms) [swingRms, withSwing] = [e, q];
    }
  }
  if (withSwing !== best) withSwing = refine(withSwing, unit, [...noCurve, 9, 10, 11]);
  if (rms(residuals(withSwing, unit)) < 0.6 * rms(residuals(best, unit))) best = withSwing;

  const r = residuals(best, unit);
  const errors = unit.map((_, i) => Math.hypot(r[i * 3]!, r[i * 3 + 1]!, r[i * 3 + 2]!) / DEG);
  // Mean radius of an ellipse over time is a(1 + e²/2).
  const e2 = best[3]! ** 2 + best[4]! ** 2;
  const meanR = unit.slice(-421).reduce((a, u) => a + u.r, 0) / 421;
  const fit = toFit(best, pole, meanR / (1 + e2 / 2));
  fit.longitude[0] = wrap(fit.longitude[0]);
  fit.rmsDeg = Number(rms(r).toFixed(3));
  fit.worstDeg = Number(Math.max(...errors).toFixed(3));
  body.moonFit = fit;
  console.log(
    body.id.padEnd(10),
    `rms ${fit.rmsDeg}°  worst ${fit.worstDeg}°  a ${fit.aKm.toFixed(0)} (table ${m.a})`,
    `e ${Math.sqrt(e2).toFixed(4)} (${m.e})`,
    `i ${((2 * Math.asin(Math.hypot(best[5]!, best[6]!))) / DEG).toFixed(2)} (${m.inclination})`,
    fit.swing ? `swing ${Math.abs(fit.swing[0]).toFixed(1)}° / ${(360 / fit.swing[1] / YEAR).toFixed(0)} yr` : '',
  );
}

const only = process.env.MOON?.split(',');
for (const body of data.bodies) {
  if (body.moon && body.id !== 'moon' && (!only || only.includes(body.id))) await fitMoon(body);
}
if (!only || process.env.OUT) writeFileSync(process.env.OUT ?? FILE, `${JSON.stringify(data, null, 1)}\n`);
