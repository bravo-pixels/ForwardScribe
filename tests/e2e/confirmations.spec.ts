import { test, expect } from '@playwright/test';
import { onboardUser } from './helpers';
import { dialogMessages, installTauriMock, setDialogAnswer } from './tauri-mock';

test.describe('Confirmations and passphrase entry', () => {
  test('a delete waits for the native dialog, and only proceeds on Ok', async ({ page }) => {
    // The real app has no working browser confirm(); seeing one means a call site regressed.
    const browserDialogs: string[] = [];
    page.on('dialog', async dialog => {
      browserDialogs.push(dialog.message());
      await dialog.dismiss();
    });

    await onboardUser(page, 'ConfirmPass123!');
    await page.locator('nav').getByRole('link').filter({ hasText: /Contacts/i }).first().click();
    await page.getByRole('button', { name: /Add Contact/i }).first().click();
    const modal = page.locator('.fixed', { hasText: /Add Contact/i });
    await modal.locator('input').first().fill('Confirm Test Contact');
    await modal.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Confirm Test Contact')).toBeVisible();

    await setDialogAnswer(page, 'Cancel');
    await page.getByRole('button', { name: /^Delete$/i }).first().click();
    await expect.poll(async () => (await dialogMessages(page)).length).toBe(1);
    await page.waitForTimeout(100);
    await expect(page.getByText('Confirm Test Contact')).toBeVisible();

    await setDialogAnswer(page, 'Ok');
    await page.getByRole('button', { name: /^Delete$/i }).first().click();
    await expect(page.getByText('Confirm Test Contact')).not.toBeVisible();

    expect(browserDialogs).toEqual([]);
  });

  test('a failed unlock explains what to do, since Help is out of reach while locked', async ({ page }) => {
    await onboardUser(page, 'CorrectPass123!');
    await page.waitForTimeout(600); // Saves are debounced 500ms.
    await page.goto('/');

    await page.locator('input[type="password"]').first().fill('WrongPass123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText('Incorrect passphrase or corrupted data')).toBeVisible();

    await page.getByText('What does this mean, and what can I do?').click();
    await expect(page.getByText(/Your printed PDF/)).toBeVisible();
  });

  test('both passphrase fields can be revealed when creating a binder', async ({ page }) => {
    await installTauriMock(page);
    await page.goto('/');
    await page.getByText(/Somewhere else/i).click();
    await page.getByRole('button', { name: /Continue/i }).click();

    await page.locator('input[type="password"]').first().fill('RevealPass123!');
    await expect(page.getByRole('button', { name: 'Show password' })).toHaveCount(2);
    await page.getByRole('button', { name: 'Show password' }).first().click();
    await expect(page.locator('input[type="password"]')).toHaveCount(1);
  });
});
