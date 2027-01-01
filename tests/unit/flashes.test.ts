import { expect, it } from 'vitest';
import { MOST_TURNS } from '../../src/render/special/BlackHoleView';
import { TURNS } from '../../src/render/special/PulsarView';

/** WCAG 2.3.1: nothing may flash more than three times in any second. */
const SAFE = 3;

it('keeps beams and discs far below a harmful flash rate', () => {
  // Both beams can sweep past the camera on each turn.
  expect(2 * TURNS).toBeLessThan(SAFE / 2);
  expect(MOST_TURNS).toBeLessThan(SAFE / 2);
});
