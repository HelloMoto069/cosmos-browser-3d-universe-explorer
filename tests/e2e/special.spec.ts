import { devices, expect, test, type Page } from '@playwright/test';
import { shot, watchErrors } from './helpers';

const memory = async (page: Page): Promise<number> => parseFloat((await page.locator('dt', { hasText: 'GPU memory' }).locator('xpath=following-sibling::dd').innerText()).replace(/,/g, ''));

async function open(page: Page, tab: 'Places' | 'Sandbox'): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  const button = page.getByRole('button', { name: tab, exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true' && (tab === 'Sandbox' || (await page.locator('.panel').count()) === 0)) await button.click();
  return errors;
}

async function visit(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Special', exact: true }).click();
  await page.locator('.stars').getByRole('button', { name, exact: true }).click();
  await expect(page.locator('.info h2')).toHaveText(name);
  await page.getByRole('button', { name: 'Go to' }).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go to' })).toBeVisible({ timeout: 100_000 });
}

test('visits the black hole, and frees its picture of the sky after leaving', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page, 'Places');
  await visit(page, 'Sagittarius A*');
  await expect(page.locator('.info')).toContainText('4.30 million × the Sun');
  await page.waitForTimeout(1500);
  await shot(page, 'sagittarius-a');
  await page.getByRole('button', { name: 'Debug' }).click();
  const near = await memory(page);
  await page.getByRole('button', { name: 'Places', exact: true }).click();
  await visit(page, 'Ring Nebula');
  await page.getByRole('button', { name: 'Debug' }).click();
  await expect.poll(() => memory(page)).toBeLessThan(near - 30);
  expect(errors).toEqual([]);
});

test('visits a pulsar', async ({ page }) => {
  const errors = await open(page, 'Places');
  await visit(page, 'Vela Pulsar');
  await expect(page.locator('.info')).toContainText('89.3 ms');
  await expect(page.locator('.info')).toContainText('Slowed down');
  await page.waitForTimeout(1000);
  await shot(page, 'vela-pulsar');
  expect(errors).toEqual([]);
});

test('visits a nebula', async ({ page }) => {
  const errors = await open(page, 'Places');
  await visit(page, 'Orion Nebula');
  await expect(page.locator('.info')).toContainText('NGC 1976');
  await page.waitForTimeout(3000);
  await shot(page, 'orion-nebula');
  expect(errors).toEqual([]);
});

test('swaps the Sun for nothing, then brings it back', async ({ page }) => {
  const errors = await open(page, 'Sandbox');
  await page.getByRole('button', { name: /^Nothing/ }).click();
  await expect(page.locator('.tag.sandbox')).toBeVisible();
  await expect(page.getByText('Helper light, not real')).toBeVisible();
  await expect(page.locator('.events')).toContainText('Flying away: Mercury');
  await page.getByRole('button', { name: 'See the orbits' }).click();
  await page.waitForTimeout(4000);
  await shot(page, 'sandbox-nothing');
  await page.getByLabel('Helper light').uncheck();
  await expect(page.getByText('Helper light, not real')).toBeHidden();
  await page.getByRole('button', { name: 'Bring the Sun back' }).click();
  await expect(page.locator('.tag.sandbox')).toBeHidden();
  await expect(page.locator('.info h2')).not.toHaveText('Where the Sun was');
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  const { viewport, isMobile, hasTouch, userAgent } = devices['Pixel 7'];
  test.use({ viewport, isMobile, hasTouch, userAgent });

  test('the sandbox panel opens and closes', async ({ page }) => {
    const errors = await open(page, 'Sandbox');
    await page.getByRole('button', { name: /^Black hole, same mass/ }).click();
    await expect(page.getByTestId('energy')).toContainText('%');
    await shot(page, 'sandbox-phone');
    await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
    await expect(page.locator('.panel')).toHaveCount(0);
    await expect(page.locator('.tag.sandbox')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
