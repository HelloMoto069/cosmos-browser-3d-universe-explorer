import { readFileSync } from 'node:fs';
import { devices, expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { shot, text, watchErrors } from './helpers';

async function openGalaxies(page: Page): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  if ((await page.locator('.panel').count()) === 0) await page.getByRole('button', { name: 'Places' }).click();
  await page.getByRole('button', { name: 'Galaxies' }).click();
  return errors;
}

const goButton = (page: Page) => page.getByRole('button', { name: 'Go to' });
async function goTo(page: Page): Promise<void> {
  await goButton(page).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(goButton(page)).toBeVisible({ timeout: 40_000 });
}
const list = (page: Page, kind: 'stars' | 'galaxies') =>
  page.getByRole('heading', { name: `Procedural ${kind} nearest` }).locator('+ ul').getByRole('button');

/** Things now on the GPU, from the debug panel. */
const onGpu = async (page: Page) =>
  (await page.locator('.panel .rows div', { hasText: 'textures' }).locator('dd').innerText()).split('/').map(Number) as [number, number];

test('a browser generates the same universe as Node', async ({ page }) => {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: 'tests/fixtures/universeHash.ts', formats: ['iife'], name: 'fixture' } },
  });
  const { output } = (Array.isArray(built) ? built[0] : built) as { output: { code: string }[] };
  await page.addScriptTag({ content: output[0]!.code });
  const hashes = await page.evaluate(() =>
    (globalThis as unknown as { fixture: { universeHashes(seed: string): unknown } }).fixture.universeHashes('cosmos-1'),
  );
  expect(hashes).toEqual(JSON.parse(readFileSync('tests/fixtures/universe-hash.json', 'utf8')));
});

/** Counts the 512-pixel pictures on the GPU. Only galaxies have them. */
async function watchGalaxyMaps(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const live = new Set<unknown>();
    let bound: unknown = null;
    const gl = WebGL2RenderingContext.prototype;
    const { bindTexture, texStorage2D, deleteTexture } = gl;
    gl.bindTexture = function (target, texture) {
      bound = texture;
      bindTexture.call(this, target, texture);
    };
    gl.texStorage2D = function (target, levels, format, width, height) {
      if (width === 512 && height === 512) live.add(bound);
      texStorage2D.call(this, target, levels, format, width, height);
    };
    gl.deleteTexture = function (texture) {
      live.delete(texture);
      deleteTexture.call(this, texture);
    };
    Object.assign(window, { galaxyMaps: live });
  });
  return () => page.evaluate(() => (window as unknown as { galaxyMaps: Set<unknown> }).galaxyMaps.size);
}

test('leaves the Milky Way, reaches another galaxy, and frees it on return', async ({ page }) => {
  const galaxyMaps = await watchGalaxyMaps(page);
  const errors = await openGalaxies(page);
  await expect(list(page, 'galaxies').first()).toBeVisible();
  await page.getByRole('button', { name: 'Debug' }).click();
  // Startup is over once nothing new has appeared for a while.
  let before = await onGpu(page);
  for (let calm = 0; calm < 4; ) {
    await page.waitForTimeout(1000);
    const now = await onGpu(page);
    calm = String(now) === String(before) ? calm + 1 : 0;
    before = now;
  }
  await page.getByRole('button', { name: 'Places' }).click();

  await page.getByRole('button', { name: 'Milky Way', exact: true }).click();
  await expect(page.locator('.info')).toContainText('Real data');
  await goTo(page);
  await page.waitForTimeout(2500);
  await shot(page, 'milky-way');

  const other = list(page, 'galaxies').first();
  const name = await other.innerText();
  await other.click();
  await expect(page.locator('.info h2')).toHaveText(name);
  await expect(page.locator('.info')).toContainText('Procedural');
  await goTo(page);
  await page.waitForTimeout(2500);
  await shot(page, 'other-galaxy');
  expect(await galaxyMaps()).toBe(2);

  await page.getByRole('button', { name: 'Solar System' }).click();
  await page.locator('.bodies').getByRole('button', { name: 'Earth', exact: true }).click();
  await goTo(page);
  await page.getByRole('button', { name: 'Debug' }).click();
  await expect.poll(galaxyMaps, { timeout: 15_000 }).toBe(1);
  // These may stay: the glow's second picture, and the maps of the Sun and Moon, sent once they are in view.
  await expect.poll(async () => (await onGpu(page))[1], { timeout: 15_000 }).toBeLessThanOrEqual(before[1] + 3);
  await expect.poll(async () => (await onGpu(page))[0], { timeout: 15_000 }).toBeLessThanOrEqual(before[0] + 2);
  expect(errors).toEqual([]);
});

test('visits a made-up star and one of its planets', async ({ page }) => {
  const errors = await openGalaxies(page);
  const stars = list(page, 'stars');
  await expect(stars.first()).toBeVisible({ timeout: 15_000 });
  // Bands of stars arrive one by one, which reorders the list.
  await page.waitForTimeout(3000);
  const planets = page.getByLabel('Planets').getByRole('button');
  for (let i = 0; i < 10; i++) {
    const name = await stars.nth(i).innerText();
    await stars.nth(i).click();
    await expect(page.locator('.info h2')).toHaveText(name);
    if ((await planets.count()) > 1) break;
  }
  await expect(page.locator('.info')).toContainText('Procedural star');
  await goTo(page);
  await shot(page, 'made-up-star');
  await planets.nth(1).click();
  await expect(page.locator('.info')).toContainText('It is not a known planet');
  await goTo(page);
  await page.waitForTimeout(500);
  await shot(page, 'made-up-planet');
  expect(await text(page, 'distance')).toMatch(/km|m$/);
  expect(errors).toEqual([]);
});

test('still shows the real sky when background threads fail', async ({ page }) => {
  await page.route('**/background.worker*', (route) => route.abort());
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(String(e)));
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  await page.getByRole('button', { name: 'Galaxies' }).click();
  await expect(page.getByText('None close by.')).toBeVisible();
  await page.getByRole('button', { name: 'Stars', exact: true }).click();
  await expect(page.getByLabel('Find a place')).toBeVisible();
  expect(crashes).toEqual([]);
});

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  test.use(phone);
  test('reaches the Milky Way overview', async ({ page }) => {
    const errors = await openGalaxies(page);
    await page.getByRole('button', { name: 'Milky Way', exact: true }).tap();
    await page.getByRole('button', { name: 'Places' }).tap();
    await goTo(page);
    await page.waitForTimeout(3000);
    await shot(page, 'phone-milky-way');
    expect(errors).toEqual([]);
  });
});
