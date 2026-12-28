import { expect, type Page } from '@playwright/test';
import { installTauriMock } from '../e2e/tauri-mock';

export const OUT = 'pics';
const PASSPHRASE = 'Maple-Harbor-Lantern-2048';

// Two providers "detected", so the first-launch screen looks like it does on a typical Mac.
async function detectSomeProviders(page: Page) {
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => unknown } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = (cmd, args, options) =>
      cmd === 'detect_providers'
        ? Promise.resolve([
            { name: 'iCloud Drive', path: '/Users/you/Library/Mobile Documents/com~apple~CloudDocs', note: null },
            { name: 'Dropbox', path: '/Users/you/Library/CloudStorage/Dropbox', note: null },
          ])
        : invoke(cmd, args, options);
  });
}

export async function startWithDemoData(page: Page, opts: { slow?: boolean; shoot?: boolean } = {}) {
  const pause = (ms: number) => (opts.slow ? page.waitForTimeout(ms) : Promise.resolve());
  await installTauriMock(page);
  await detectSomeProviders(page);
  await page.goto('/');
  await expect(page.getByText(/Somewhere else/i)).toBeVisible();
  await pause(1200);
  if (opts.shoot) await page.screenshot({ path: `${OUT}/vault-location.png`, fullPage: true });

  await page.getByText(/Somewhere else/i).click();
  await pause(500);
  await page.getByRole('button', { name: /Continue/i }).click();
  const passwords = page.locator('input[type="password"]');
  await passwords.first().waitFor();
  await pause(600);
  await passwords.first().pressSequentially(PASSPHRASE, { delay: opts.slow ? 35 : 0 });
  await passwords.nth(1).pressSequentially(PASSPHRASE, { delay: opts.slow ? 35 : 0 });
  await pause(400);
  await page.getByRole('button', { name: 'Load Demo Data' }).click();
  await page.getByRole('button', { name: 'Load Demo Data' }).click();
  await expect(page.locator('nav')).toBeVisible();
  // Let the dashboard settle (counts, completeness) before anything is captured.
  await page.waitForTimeout(800);
}

export async function openSection(page: Page, name: RegExp) {
  await page.locator('nav').getByRole('link', { name }).first().click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}
