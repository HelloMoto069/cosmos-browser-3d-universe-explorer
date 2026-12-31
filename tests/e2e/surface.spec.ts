import { devices, expect, test, type Page } from '@playwright/test';
import { shot, text, watchErrors } from './helpers';

// Few pixels, so software rendering reaches the ground in good time.
test.use({ viewport: { width: 640, height: 480 } });

async function select(page: Page, name: string): Promise<void> {
  if ((await page.locator('.panel').count()) === 0) await page.getByRole('button', { name: 'Places' }).click();
  await page.locator('.bodies').getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Places' }).click();
  await expect(page.locator('.info h2')).toHaveText(name);
}

/** Flies down and waits until the height above ground is a few metres. */
async function descend(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Descend' }).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go to' })).toBeVisible({ timeout: 100_000 });
  await expect(page.getByTestId('height')).toContainText(/ m$/);
}
const row = (page: Page, name: string) => page.locator('.panel .rows div', { hasText: name }).locator('dd').innerText();

test('descends to the Moon, and frees its ground after leaving', async ({ page }) => {
  test.setTimeout(170_000);
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  await select(page, 'Moon');
  await descend(page);
  await shot(page, 'moon-ground');
  await page.getByRole('button', { name: 'Debug' }).click();
  await expect.poll(async () => parseInt(await row(page, 'Ground patches'), 10)).toBeGreaterThan(100);
  const near = parseFloat(await row(page, 'GPU memory'));
  await page.getByRole('button', { name: 'Debug' }).click();
  await page.getByRole('button', { name: 'Go to' }).click();
  await expect(page.getByRole('button', { name: 'Go to' })).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Debug' }).click();
  await expect.poll(() => row(page, 'Ground patches')).toBe('None');
  expect(parseFloat(await row(page, 'GPU memory'))).toBeLessThan(near - 5);
  expect(errors).toEqual([]);
});

test('keeps a smooth ball when the heights are missing', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/heights/mars.bin', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  await select(page, 'Mars');
  await page.getByRole('button', { name: 'Descend' }).click();
  await expect(page.locator('.status')).toContainText('could not be loaded', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Go to' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('height')).toContainText(/ m$/);
});

test('keeps a smooth ball when ground cannot be made', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/background.worker*', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  await select(page, 'Io');
  await page.getByRole('button', { name: 'Descend' }).click();
  await expect(page.locator('.status')).toContainText('could not be loaded', { timeout: 60_000 });
});

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7']!;
  test.use(phone);
  test('descends to Mars', async ({ page }) => {
    test.setTimeout(170_000);
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('distance')).toContainText('km');
    await select(page, 'Mars');
    await descend(page);
    expect(await text(page, 'height')).toMatch(/ m$/);
    await shot(page, 'mars-phone');
    expect(errors).toEqual([]);
  });
});
