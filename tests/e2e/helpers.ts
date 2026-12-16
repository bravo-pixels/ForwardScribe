import { expect, type Page } from '@playwright/test';
import { installTauriMock } from './tauri-mock';

/**
 * Helper to bypass the initial setup screen and authenticate a fresh browser context.
 * Useful for tests that need to evaluate app functionality rather than the login process itself.
 */
export async function onboardUser(page: Page, passphrase = 'TestPassphrase123!') {
  await installTauriMock(page);
  await page.goto('/');
  await page.getByAltText('ForwardScribe').waitFor();

  // Phase 9: the first screen is "Where should ForwardScribe keep your vault?", not
  // the create-binder form directly. No providers are "detected" under the mock, so
  // select "Somewhere else" and continue — this opens a native folder-picker dialog,
  // which the Tauri mock resolves to a fixed fake path.
  await page.getByText(/Somewhere else/i).click();
  await page.getByRole('button', { name: /Continue/i }).click();

  // Now on the create-binder form.
  await page.getByAltText('ForwardScribe').waitFor();
  const passwords = page.locator('input[type="password"]');
  // Fill both the new password and confirm password fields
  await passwords.first().fill(passphrase);
  await passwords.nth(1).fill(passphrase);

  await page.locator('button[type="submit"]').click();
  await expect(page.locator('nav')).toBeVisible();
}
