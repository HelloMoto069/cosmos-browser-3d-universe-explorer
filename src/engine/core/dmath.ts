/**
 * exp, log, sine, cosine and atan2 built only from exact IEEE operations. The built-in ones may
 * differ in the last digit between browsers, which would make the same seed give different stars.
 */
const LN2_HIGH = 6.93147180369123816490e-1;
const LN2_LOW = 1.90821492927058770002e-10;
const HALF_PI_HIGH = 1.57079632673412561417;
const HALF_PI_LOW = 6.07710050650619224932e-11;

const view = new DataView(new ArrayBuffer(8));
/** Multiplies by a power of two, exactly. */
function power2(k: number): number {
  view.setUint32(0, (k + 1023) << 20);
  view.setUint32(4, 0);
  return view.getFloat64(0);
}

export function dexp(x: number): number {
  if (x < -700) return 0;
  if (x > 700) return Infinity;
  const k = Math.round(x / Math.LN2);
  const r = x - k * LN2_HIGH - k * LN2_LOW;
  let sum = 1;
  for (let n = 14; n > 0; n--) sum = 1 + (sum * r) / n;
  return sum * power2(k);
}

export function dlog(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  view.setFloat64(0, x);
  let k = ((view.getUint32(0) >>> 20) & 0x7ff) - 1023;
  if (k === -1023) return dlog(x * 2 ** 60) - 60 * Math.LN2;
  let m = x * power2(-k);
  if (m > Math.SQRT2) {
    m /= 2;
    k++;
  }
  const s = (m - 1) / (m + 1);
  const z = s * s;
  let sum = 0;
  for (let n = 23; n > 0; n -= 2) sum = sum * z + 1 / n;
  return k * LN2_HIGH + (2 * s * sum + k * LN2_LOW);
}

function sine(r: number): number {
  let sum = 1;
  for (let n = 17; n > 1; n -= 2) sum = 1 - (sum * r * r) / (n * (n - 1));
  return r * sum;
}
function cosine(r: number): number {
  let sum = 1;
  for (let n = 18; n > 0; n -= 2) sum = 1 - (sum * r * r) / (n * (n - 1));
  return sum;
}

function quarter(x: number, shift: number): number {
  const k = Math.round(x / (Math.PI / 2));
  const r = x - k * HALF_PI_HIGH - k * HALF_PI_LOW;
  const q = (((k + shift) % 4) + 4) % 4;
  const v = q % 2 === 0 ? sine(r) : cosine(r);
  return q < 2 ? v : -v;
}
/** Good for angles of ordinary size, up to about a million radians. */
export const dsin = (x: number): number => quarter(x, 0);
export const dcos = (x: number): number => quarter(x, 1);

function arctangent(x: number): number {
  // Halves the angle twice, so the series converges fast.
  let t = x;
  for (let i = 0; i < 2; i++) t /= 1 + Math.sqrt(1 + t * t);
  const z = t * t;
  let sum = 0;
  for (let n = 25; n > 0; n -= 2) sum = 1 / n - sum * z;
  return 4 * t * sum;
}
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  const a = ay > ax ? Math.PI / 2 - arctangent(ax / ay) : arctangent(ay / ax);
  const b = x < 0 ? Math.PI - a : a;
  return y < 0 ? -b : b;
}

export const dpow = (base: number, exponent: number): number => (base === 0 ? 0 : dexp(exponent * dlog(base)));
