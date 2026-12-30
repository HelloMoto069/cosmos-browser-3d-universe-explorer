import { devices, expect, test, type Page } from '@playwright/test';

/** Fails the test on any console error, which includes shader compile errors. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` });
const text = (page: Page, id: string) => page.getByTestId(id).innerText();

/** Share of canvas pixels brighter than the background, read from a screenshot. */
async function litShare(page: Page): Promise<number> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext('2d')!;
    g.drawImage(image, 0, 0);
    // Centre region only, clear of the HUD and panels.
    const [w, h] = [Math.floor(c.width * 0.6), Math.floor(c.height * 0.5)];
    const p = g.getImageData(Math.floor(c.width * 0.05), Math.floor(c.height * 0.2), w, h).data;
    let lit = 0;
    for (let i = 0; i < p.length; i += 4) if (p[i]! + p[i + 1]! + p[i + 2]! > 60) lit++;
    return lit / (w * h);
  }, png);
}

async function open(page: Page): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('m');
  await page.waitForTimeout(500);
  return errors;
}

test('flies and changes speed', async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.down('KeyS');
  await expect.poll(() => text(page, 'speed')).not.toMatch(/^0\.00/);
  await page.keyboard.up('KeyS');
  await expect.poll(() => text(page, 'speed')).toMatch(/^0\.00/);

  await page.mouse.move(400, 400);
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, -400);
  await expect.poll(() => text(page, 'cruise')).toMatch(/ c$|ly\/s$/);
  await page.getByLabel('Cruise speed').focus();
  await page.keyboard.press('Home');
  await expect.poll(() => text(page, 'cruise')).toContain('1.00 m/s');
  expect(errors).toEqual([]);
});

test('shows the 1 AU site, and visibly fails without the floating origin', async ({ page }) => {
  const errors = await open(page);
  await shot(page, 'desktop-au');
  const good = await litShare(page);
  expect(good).toBeGreaterThan(0.03);
  await page.getByLabel(/Floating origin/).uncheck();
  await expect(page.getByText(/32-bit positions can only move in 16\.4 km steps/)).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'desktop-naive');
  expect(Math.abs((await litShare(page)) - good)).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});

test('never shows a blank frame when the resolution adapts', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { blank: 0, resizes: 0 };
    Object.assign(window, { seen });
    let width = 0;
    const check = () => {
      requestAnimationFrame(check);
      const canvas = document.querySelector<HTMLCanvasElement>('.view canvas');
      const gl = canvas?.getContext('webgl2');
      if (!canvas || !gl) return;
      const pixel = new Uint8Array(4);
      gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (pixel[3] === 0) seen.blank++;
      if (width && width !== canvas.width) seen.resizes++;
      width = canvas.width;
    };
    // Started late, so it runs after the app's own callback in every frame.
    setTimeout(() => requestAnimationFrame(check), 1500);
  });
  const errors = await open(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const seen = () =>
    page.evaluate(() => (window as unknown as { seen: { blank: number; resizes: number } }).seen);
  await expect.poll(async () => (await seen()).resizes, { timeout: 20_000 }).toBeGreaterThan(1);
  expect((await seen()).blank).toBe(0);
  expect(errors).toEqual([]);
});

test('jumps between sites and reports debug data', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: /^Test sphere/ }).click();
  await page.waitForTimeout(500);
  await shot(page, 'desktop-sphere');
  await page.getByRole('button', { name: /^Central light/ }).click();
  await page.waitForTimeout(500);
  await shot(page, 'desktop-light');

  await page.getByRole('button', { name: 'Debug' }).click();
  await expect(page.getByText('Draw calls')).toBeVisible();
  await expect(page.getByText('Test system (system)')).toBeVisible();
  await shot(page, 'desktop-debug');
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('panels start collapsed and the stick moves the camera', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('.panel')).toHaveCount(0);
    await shot(page, 'phone');

    const before = await text(page, 'distance');
    const box = (await page.locator('.stick').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 10);
    await expect.poll(() => text(page, 'distance')).not.toBe(before);
    await page.mouse.up();
    await expect.poll(() => text(page, 'speed')).toMatch(/^0\.00/);

    await page.getByRole('button', { name: 'Controls' }).click();
    await expect(page.getByText('Twist')).toBeVisible();
    await shot(page, 'phone-panel');
    expect(errors).toEqual([]);
  });
});
