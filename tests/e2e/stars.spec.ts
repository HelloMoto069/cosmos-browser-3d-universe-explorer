import { devices, expect, test, type Page } from '@playwright/test';
import { shot, text, watchErrors } from './helpers';

async function openStars(page: Page): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  if ((await page.locator('.panel').count()) === 0) await page.getByRole('button', { name: 'Places' }).click();
  await page.getByRole('button', { name: 'Stars', exact: true }).click();
  await expect(page.getByLabel('Find a place')).toBeVisible();
  return errors;
}

async function pick(page: Page, query: string, name: string): Promise<void> {
  await page.getByLabel('Find a place').fill(query);
  await page.locator('.stars').getByRole('button', { name, exact: true }).first().click();
  await expect(page.locator('.info h2')).toHaveText(name);
}

const goButton = (page: Page) => page.getByRole('button', { name: 'Go to' });

async function goTo(page: Page): Promise<void> {
  await goButton(page).click();
  await expect(page.getByRole('button', { name: 'Travelling…' })).toBeVisible();
  await expect(goButton(page)).toBeVisible({ timeout: 40_000 });
}

/** Turns to the selection with V. The canvas is focused first, so the search box does not eat it. */
async function lookAt(page: Page): Promise<void> {
  await page.getByLabel('Find a place').blur();
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(3500);
}

test('shows the real sky with constellations', async ({ page }) => {
  const errors = await openStars(page);
  // ε Orionis is the middle star of the belt.
  await pick(page, 'Alnilam', 'Alnilam');
  await lookAt(page);
  await shot(page, 'orion');
  await page.getByLabel('Constellations').check();
  await page.waitForTimeout(400);
  await shot(page, 'orion-lines');
  await pick(page, 'Megrez', 'Megrez');
  await lookAt(page);
  await shot(page, 'plough');
  expect(errors).toEqual([]);
});

test('flies to Alpha Centauri, finds the Sun, and unloads on return', async ({ page }) => {
  const errors = await openStars(page);
  await pick(page, 'Rigil', 'Rigil Kentaurus');
  await expect(page.locator('.info')).toContainText('4.32 ly');
  await goTo(page);
  await page.waitForTimeout(600);
  await shot(page, 'alpha-centauri');
  await page.getByRole('button', { name: 'Solar System' }).click();
  await page.locator('.bodies').getByRole('button', { name: 'Sun', exact: true }).click();
  await expect(page.getByTestId('distance')).toContainText('ly');
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(3500);
  await expect(page.locator('.labels span.shown', { hasText: 'Sun' })).toBeVisible();
  await shot(page, 'sun-from-alpha-centauri');
  await page.locator('.bodies').getByRole('button', { name: 'Earth', exact: true }).click();
  await goTo(page);
  await page.getByRole('button', { name: 'Debug' }).click();
  await expect(page.getByText('Earth (planet)')).toBeVisible();
  expect(errors).toEqual([]);
});

test('reaches a giant and a red dwarf', async ({ page }) => {
  const errors = await openStars(page);
  await pick(page, 'Alpha Ori', 'Betelgeuse');
  await goTo(page);
  await page.waitForTimeout(500);
  await shot(page, 'betelgeuse');
  await pick(page, 'HIP 87937', "Barnard's Star");
  await goTo(page);
  await page.waitForTimeout(500);
  await shot(page, 'barnard');
  expect(errors).toEqual([]);
});

test('handles a star of unknown distance, and picks a star by clicking', async ({ page }) => {
  const errors = await openStars(page);
  await pick(page, 'Beta Phe', 'β Phe');
  await expect(goButton(page)).toHaveCount(0);
  await expect(page.getByTestId('distance')).toContainText('Unknown');
  await page.getByRole('button', { name: 'Look at' }).click();
  await page.waitForTimeout(3500);
  await shot(page, 'unknown-distance');
  // Select something else, then click the star, which is now in the middle of the view.
  await pick(page, 'Vega', 'Vega');
  await page.mouse.click(640, 360);
  await expect(page.locator('.info h2')).toHaveText('β Phe');
  expect(errors).toEqual([]);
});

test('keeps working when the star file is missing', async ({ page }) => {
  await page.route('**/data/stars.bin', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('distance')).toContainText('km');
  await page.getByRole('button', { name: 'Stars', exact: true }).click();
  await expect(page.getByText('The star catalogue could not be loaded.')).toBeVisible();
  await page.getByRole('button', { name: 'Solar System' }).click();
  await page.locator('.bodies').getByRole('button', { name: 'Moon', exact: true }).click();
  await expect(page.locator('.info h2')).toHaveText('Moon');
  expect(await text(page, 'distance')).toContain('km');
});

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('searches and travels to a star', async ({ page }) => {
    const errors = await openStars(page);
    await shot(page, 'phone-stars');
    await page.getByLabel('Find a place').fill('sirius');
    await page.locator('.stars').getByRole('button', { name: 'Sirius', exact: true }).tap();
    await page.getByRole('button', { name: 'Places' }).tap();
    await goTo(page);
    await page.waitForTimeout(500);
    await page.locator('.info-title').tap();
    await expect(page.getByText('Estimated', { exact: true })).toBeVisible();
    await shot(page, 'phone-sirius');
    expect(errors).toEqual([]);
  });
});
