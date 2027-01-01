import { devices, expect, test, type Page } from '@playwright/test';
import { shot, watchErrors } from './helpers';

const title = (page: Page) => page.locator('.info h2');
// Without a graphics card the first frame can take a while.
const ready = (page: Page) => expect(page.getByTestId('distance').or(page.getByTestId('height'))).toBeVisible({ timeout: 30_000 });
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name });

async function open(page: Page, path = '/'): Promise<string[]> {
  const errors = watchErrors(page);
  await page.goto(path);
  await ready(page);
  return errors;
}

test('finds any place from one box, by keyboard alone', async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press('/');
  const box = page.getByLabel('Find a place');
  await expect(box).toBeFocused();
  await page.keyboard.type('m42');
  await expect(page.locator('.found')).toContainText('Nebula');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Orion Nebula');
  await box.fill('sir');
  await expect(page.locator('.found').getByRole('button', { name: 'Sirius', exact: true })).toBeVisible();
  await shot(page, 'search');
  await box.fill('titan');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText(/Titan/);
  await box.focus();
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('');
  await box.fill('qqqzzz');
  await expect(page.getByText('Nothing with that name.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('saves a place, finds it again after a reload, and deletes it with a way back', async ({ page }) => {
  const errors = await open(page);
  await tab(page, 'Saved').click();
  await page.getByRole('button', { name: 'Save place' }).click();
  await page.getByLabel('Name of this place').fill('Home');
  await page.keyboard.press('Enter');
  await page.reload();
  await ready(page);
  await page.getByLabel('Find a place').fill('jupiter');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Jupiter');
  await tab(page, 'Saved').click();
  await shot(page, 'saved');
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(title(page)).toHaveText('Earth');
  await page.getByRole('button', { name: 'Delete Home' }).click();
  await expect(page.getByText('No saved places yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a copied link opens the same view for someone else', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await open(page);
  await tab(page, 'Settings').click();
  await page.getByLabel('Jump instead of flying').check();
  await tab(page, 'Places').click();
  await page.getByLabel('Find a place').fill('saturn');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Go to' }).click();
  await expect(page.getByTestId('distance')).toContainText('km');
  await page.getByRole('button', { name: 'Pause' }).click();
  await tab(page, 'Saved').click();
  const distance = await page.getByTestId('distance').innerText();
  const date = await page.getByTestId('date').innerText();
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const other = await (await browser.newContext()).newPage();
  const otherErrors = await open(other, link);
  await expect(title(other)).toHaveText('Saturn');
  await expect(other.getByTestId('distance')).toHaveText(distance);
  await expect(other.getByTestId('date')).toHaveText(date);
  expect(other.url()).not.toContain('#');
  await shot(other, 'opened-link');
  await other.evaluate(() => (window.location.hash = 'v=1&in=nonsense'));
  await expect(other.getByText('That link is damaged')).toBeVisible();
  await other.evaluate((hash) => (window.location.hash = hash), link.split('#')[1]!.replace('v=1', 'v=999'));
  await expect(other.getByText('saved with another version of Cosmos')).toBeVisible({ timeout: 15_000 });
  expect([...errors, ...otherErrors]).toEqual([]);
});

test('takes a picture with names and a caption at the size asked for', async ({ page }) => {
  const errors = await open(page);
  await page.waitForTimeout(1500);
  await page.keyboard.press('KeyP');
  await expect(page.locator('.hud')).toHaveCount(0);
  await page.getByLabel('Size').selectOption({ label: '2560 px' });
  await shot(page, 'photo-mode');
  const coming = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Take picture' }).click();
  const file = await coming;
  expect(file.suggestedFilename()).toMatch(/^cosmos-earth-\d{4}-\d\d-\d\d\.png$/);
  await file.saveAs('test-results/picture.png');
  const size = await page.evaluate(async (bytes) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    return [image.width, image.height];
  }, [...(await import('node:fs')).readFileSync('test-results/picture.png')]);
  expect(size).toEqual([2560, 1440]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud')).toBeVisible();
  expect(errors).toEqual([]);
});

test('changes quality while running, and remembers it', async ({ page }) => {
  const errors = await open(page);
  await tab(page, 'Settings').click();
  for (const level of ['Low', 'High', 'Low']) {
    await page.getByRole('button', { name: level, exact: true }).click();
    await page.waitForTimeout(1200);
  }
  await shot(page, 'settings');
  await page.reload();
  await ready(page);
  await tab(page, 'Settings').click();
  await expect(page.getByRole('button', { name: 'Low', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('explains a lost graphics context, and comes back to the same place', async ({ page }) => {
  await open(page);
  await page.getByLabel('Find a place').fill('mars');
  await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText('Mars');
  await page.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(page.getByRole('heading', { name: 'Cosmos stopped' })).toBeVisible();
  await shot(page, 'error');
  await page.getByRole('button', { name: 'Reload with low quality' }).click();
  await ready(page);
  await expect(title(page)).toHaveText('Mars');
  await tab(page, 'Settings').click();
  await expect(page.getByRole('button', { name: 'Low', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('says so when the app file cannot be fetched', async ({ page }) => {
  await page.route('**/assets/index-*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('Cosmos could not be loaded.')).toBeVisible();
});

test('gets the stars on a second try', async ({ page }) => {
  await page.route('**/data/stars.bin', (route) => route.abort());
  await page.goto('/');
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await page.unroute('**/data/stars.bin');
  await again.click();
  await page.getByLabel('Find a place').fill('vega');
  await expect(page.locator('.found').getByRole('button', { name: 'Vega', exact: true })).toBeVisible();
});

test.describe('on a phone', () => {
  const { viewport, isMobile, hasTouch, userAgent } = devices['Pixel 7'];
  test.use({ viewport: { ...viewport, width: 360 }, isMobile, hasTouch, userAgent });
  test('fits the tabs, the saved places and photo mode', async ({ page }) => {
    const errors = await open(page);
    const nav = (await page.getByRole('navigation', { name: 'Panels' }).locator('button').first().boundingBox())!;
    const mark = (await page.locator('.brand svg').boundingBox())!;
    expect(nav.x).toBeGreaterThan(mark.x + mark.width);
    await tab(page, 'Saved').tap();
    await page.getByRole('button', { name: 'Save place' }).tap();
    await page.getByLabel('Name of this place').blur();
    await shot(page, 'phone-saved');
    await page.getByRole('button', { name: 'Photo mode' }).tap();
    await shot(page, 'phone-photo');
    await page.getByRole('button', { name: 'Done' }).tap();
    await tab(page, 'Settings').tap();
    await shot(page, 'phone-settings');
    expect(errors).toEqual([]);
  });
});
