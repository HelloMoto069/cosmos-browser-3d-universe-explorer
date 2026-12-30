import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

function sources(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((p) => /\.tsx?$/.test(p))
    .map((p) => ({ path: join(dir, p), text: readFileSync(join(dir, p), 'utf8') }));
}
const offenders = (dir: string, pattern: RegExp) =>
  sources(dir)
    .filter((f) => pattern.test(f.text))
    .map((f) => f.path);

it('keeps the engine free of React, three, UI and render imports', () => {
  expect(sources('src/engine').length).toBeGreaterThan(10);
  expect(
    offenders('src/engine', /from\s+['"](react|three|zustand|@react-three|(\.\.\/)+(ui|render|app))\b/),
  ).toEqual([]);
});

it('never uses Math.random', () => {
  expect(offenders('src', /Math\s*(\.\s*random|\[)/)).toEqual([]);
});

it('has exactly one per-frame hook', () => {
  expect(offenders('src', /useFrame\(/)).toEqual([join('src', 'app', 'CosmosCanvas.tsx')]);
});
