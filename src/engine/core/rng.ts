import { mix32 } from './hash';

/** Small deterministic generator (32-bit PCG, RXS-M-XS output). Same seed, same sequence. */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = mix32(seed ^ 0x2c1b3c6d);
  }

  nextUint(): number {
    const s = this.state;
    this.state = (Math.imul(s, 747_796_405) + 2_891_336_453) >>> 0;
    const word = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277_803_737);
    return ((word >>> 22) ^ word) >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    return this.nextUint() / 4_294_967_296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
}
