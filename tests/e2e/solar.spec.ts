import { devices, expect, test, type Page } from '@playwright/test';
import { shot, text, watchErrors } from './helpers';

async function open(page: Page): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  return errors;
}

const goButton = (page: Page) => page.getByRole('button', { name: 'Go to' });
const inList = (page: Page, name: string) =>
  page.locator('.bodies').getByRole('button', { name, exact: true });

async function goTo(page: Page, name: string): Promise<void> {
  await inList(page, name).click();
  await expect(page.locator('.info h2')).toHaveText(name);
  await goButton(page).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(goButton(page)).toBeVisible({ timeout: 40_000 });
}

/** Clicks the name drawn beside a body in the 3D view. */
async function onLabel(page: Page, name: string, clicks: number): Promise<void> {
  const label = page.locator('.labels span.shown', { hasText: name });
  await expect(label).toBeVisible();
  const box = (await label.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { clickCount: clicks });
}

/** Graphics memory in MB, from the debug panel. A texture count would depend on which moons are in view today. */
const memory = async (page: Page) =>
  parseFloat(await page.locator('.panel .rows div', { hasText: 'GPU memory' }).locator('dd').innerText());

test('travels to Saturn, and picks a moon in the view', async ({ page }) => {
  const errors = await open(page);
  await goTo(page, 'Saturn');
  await page.waitForTimeout(800);
  await shot(page, 'saturn');
  const label = page.locator('.labels span.shown[data-kind="moon"]').first();
  const moon = (await label.innerText()).trim();
  await onLabel(page, moon, 1);
  await expect(page.locator('.info h2')).toHaveText(moon);
  await onLabel(page, moon, 2);
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  // Steering hands control back.
  await page.keyboard.press('KeyS', { delay: 200 });
  await expect(goButton(page)).toBeVisible({ timeout: 2000 });
  expect(errors).toEqual([]);
});

test('controls time', async ({ page }) => {
  const errors = await open(page);
  const rate = page.getByTestId('rate');
  await expect(rate).toHaveText('Real time');
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Faster' }).click();
  await expect(rate).toHaveText('1 day/s');
  await page.getByRole('button', { name: 'Reverse time' }).click();
  await expect(rate).toHaveText('−1 day/s');
  await page.locator('canvas').click({ position: { x: 640, y: 80 } });
  await page.keyboard.press('Space');
  await expect(rate).toHaveText('Paused');
  const frozen = await text(page, 'date');
  await page.waitForTimeout(400);
  expect(await text(page, 'date')).toBe(frozen);

  const setDate = async (day: string, month: string, year: string) => {
    await page.getByLabel('Day', { exact: true }).fill(day);
    await page.getByLabel('Month', { exact: true }).fill(month);
    await page.getByLabel('Year', { exact: true }).fill(year);
    await page.getByRole('button', { name: 'Set date' }).click();
  };
  await page.getByTestId('date').click();
  await setDate('30', '2', '2026');
  await expect(page.getByRole('alert')).toHaveText('That date does not exist.');
  await setDate('30', '6', '2026');
  await expect(page.getByTestId('date')).toContainText('30 Jun 2026');
  await page.waitForTimeout(2500);
  await shot(page, 'earth-night');
  await expect(page.getByText('Lower accuracy')).toHaveCount(0);
  await page.getByTestId('date').click();
  await setDate('1', '1', '-499');
  await expect(page.getByTestId('date')).toContainText('1 Jan 500 BC');
  await expect(page.getByText('Lower accuracy')).toBeVisible();
  await page.getByRole('button', { name: 'Now' }).click();
  await expect(rate).toHaveText('Real time');
  expect(errors).toEqual([]);
});

test('frees maps after leaving a planet', async ({ page }) => {
  const errors = await open(page);
  await goTo(page, 'Neptune');
  await page.waitForTimeout(7000);
  await page.getByRole('button', { name: 'Debug' }).click();
  const before = await memory(page);
  await page.getByRole('button', { name: 'Places' }).click();
  await goTo(page, 'Jupiter');
  await page.getByRole('button', { name: 'Debug' }).click();
  expect(await memory(page)).toBeGreaterThan(before + 5);
  await shot(page, 'jupiter');
  await page.getByRole('button', { name: 'Places' }).click();
  await goTo(page, 'Neptune');
  await page.getByRole('button', { name: 'Debug' }).click();
  // One map is 11 MB.
  await expect.poll(async () => Math.abs((await memory(page)) - before), { timeout: 15_000 }).toBeLessThan(2);
  await shot(page, 'neptune');
  expect(errors).toEqual([]);
});

test('labels placeholders, and toggles orbits and names', async ({ page }) => {
  const errors = await open(page);
  await goTo(page, 'Miranda');
  await expect(page.locator('.info').getByText('Placeholder surface')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'miranda');
  await page.getByLabel('Names').uncheck();
  await expect(page.locator('.labels')).toBeHidden();
  await page.getByLabel('Orbits').uncheck();
  // Flight keys still work with the checkbox focused.
  await page.keyboard.down('KeyS');
  await expect.poll(() => text(page, 'speed')).not.toMatch(/^0\.00/);
  await page.keyboard.up('KeyS');
  expect(errors).toEqual([]);
});

test('shows the whole planetary system from far out', async ({ page }) => {
  const errors = await open(page);
  await goTo(page, 'Sun');
  await page.mouse.move(640, 300);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400);
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(5000);
  await page.keyboard.up('KeyS');
  await page.waitForTimeout(1500);
  await shot(page, 'overview');
  await expect(page.locator('.labels span.shown', { hasText: 'Sun' })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('selects, travels and opens the info card', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('.panel')).toHaveCount(0);
    await expect(page.locator('.info-body')).toHaveCount(0);
    await page.getByRole('button', { name: 'Places' }).tap();
    await page.waitForTimeout(300);
    await shot(page, 'phone-places');
    await inList(page, 'Moon').tap();
    await page.getByRole('button', { name: 'Places' }).tap();
    await goButton(page).tap();
    await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
    await expect(goButton(page)).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(800);
    await shot(page, 'phone-moon');
    await page.locator('.info-title').tap();
    await expect(page.getByText('Radius at equator')).toBeVisible();
    await page.getByTestId('date').tap();
    await shot(page, 'phone-info');
    expect(errors).toEqual([]);
  });
});
