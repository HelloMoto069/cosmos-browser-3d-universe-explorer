import type { Page } from '@playwright/test';

/** Fails the test on any console error, which includes shader compile errors and missing files. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().startsWith('Could not load')) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

export const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/${name}.png` });
export const text = (page: Page, id: string) => page.getByTestId(id).innerText();
