import { devices, expect, test, type Page } from '@playwright/test';
import { shot, text, watchErrors } from './helpers';

async function open(page: Page): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  if ((await page.locator('.panel').count()) === 0) await page.getByRole('button', { name: 'Places' }).click();
  return errors;
}

async function faster(page: Page, label: string): Promise<void> {
  for (let i = 0; i < 16 && (await text(page, 'rate')) !== label; i++) {
    const before = await text(page, 'rate');
    await page.getByRole('button', { name: 'Faster' }).click();
    await expect(page.getByTestId('rate')).not.toHaveText(before);
  }
  await expect(page.getByTestId('rate')).toHaveText(label);
}

async function setYear(page: Page, year: string): Promise<void> {
  await page.getByTestId('date').click();
  await page.getByLabel('Year', { exact: true }).fill(year);
  await page.getByRole('button', { name: 'Set date' }).click();
}

const arrive = async (page: Page) => {
  await page.getByRole('button', { name: 'Go to' }).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go to' })).toBeVisible({ timeout: 40_000 });
};

/** Share of pixels in the middle of the canvas that differ clearly between two pictures. */
const changed = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async ([one, two]) => {
      const read = async (data: string) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        canvas.drawImage(image, 0, 0);
        const w = Math.round(image.width / 3);
        const h = Math.round(image.height / 3);
        return canvas.getImageData(w, h, w, h).data;
      };
      const [x, y] = [await read(one!), await read(two!)];
      let n = 0;
      for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i]! - y[i]!) > 12) n++;
      return n / (x.length / 4);
    },
    [a.toString('base64'), b.toString('base64')],
  );

test('stars drift out of their constellations', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'Stars' }).click();
  await page.getByLabel('Find a place').fill('Alioth');
  await page.getByRole('button', { name: /Alioth/ }).first().click();
  await expect(page.locator('.info h2')).toHaveText('Alioth');
  await page.locator('canvas').click({ position: { x: 640, y: 80 } });
  await page.keyboard.press('KeyV');
  const lines = page.getByLabel('Constellations');
  if (!(await lines.isChecked())) await lines.check();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Pause' }).click();
  await shot(page, 'big-dipper-now');
  const before = await page.locator('canvas').first().screenshot();
  await setYear(page, '100000');
  await expect(page.getByTestId('date')).toHaveText('100,000 AD');
  await expect(page.getByText('Approximate')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'big-dipper-100000');
  expect(await changed(page, before, await page.locator('canvas').first().screenshot())).toBeGreaterThan(0.002);
  await setYear(page, '3,000,000');
  await expect(page.getByText('Stars held still')).toBeVisible();
  await setYear(page, '2000000000');
  await expect(page.getByRole('alert')).toContainText('a billion years');
  expect(errors).toEqual([]);
});

test('says when a planet moves too fast to show', async ({ page }) => {
  const errors = await open(page);
  await faster(page, '10 years/s');
  await expect(page.getByText('Too fast to show')).toBeVisible();
  await page.getByRole('button', { name: 'Now' }).click();
  await expect(page.getByText('Too fast to show')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Milky Way turns', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'Galaxies' }).click();
  await page.getByRole('button', { name: 'Milky Way' }).first().click();
  await arrive(page);
  await expect(page.locator('.info')).toContainText('One turn at the Sun');
  await page.waitForTimeout(3000);
  await shot(page, 'milky-way-now');
  const before = await page.locator('canvas').first().screenshot();
  await faster(page, '10 million years/s');
  await page.waitForTimeout(3000);
  await shot(page, 'milky-way-turning');
  await page.getByRole('button', { name: 'Pause' }).click();
  await setYear(page, '50000000');
  await expect(page.getByTestId('date')).toHaveText('50,000,000 AD');
  await page.waitForTimeout(4000);
  await shot(page, 'milky-way-later');
  expect(await changed(page, before, await page.locator('canvas').first().screenshot())).toBeGreaterThan(0.1);
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices['Pixel 7'];
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

  test('the time bar fits with its longest labels', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('distance')).toContainText('km');
    await setYear(page, '-900000000');
    await faster(page, '10 million years/s');
    await page.getByRole('button', { name: 'Reverse time' }).click();
    await expect(page.getByTestId('rate')).toHaveText('−10 million years/s');
    await shot(page, 'phone-deep-time');
    const box = (await page.locator('.time').boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
});
