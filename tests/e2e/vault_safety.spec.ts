import { test, expect, type Page } from '@playwright/test';
import { onboardUser } from './helpers';
import { addConflictCopy, dialogMessages, focusWindow, installTauriMock, requestClose, savedFiles, setDialogAnswer, setVaultReadError, setVaultWriteError, vaultIsEncryptedOnDisk, windowIsClosed } from './tauri-mock';

const PASSPHRASE = 'TestPassphrase123!';
// The placeholder: Input doesn't link its label to the field.
const BINDER_TITLE = 'My ForwardScribe';

async function exportBackup(page: Page): Promise<Buffer> {
  await page.locator('nav').getByRole('link', { name: 'Export' }).click();
  await page.getByRole('button', { name: /create backup/i }).first().click();
  const modal = page.locator('.fixed', { hasText: /Export Encrypted Backup/i });
  await modal.locator('input[type="password"]').first().fill(PASSPHRASE);
  await modal.locator('input[type="password"]').nth(1).fill(PASSPHRASE);
  await modal.getByRole('button', { name: /^Export$/ }).click();
  await expect.poll(async () => (await savedFiles(page)).length).toBe(1);
  return (await savedFiles(page))[0].bytes;
}

async function restoreBackup(page: Page, backup: Buffer): Promise<void> {
  await page.locator('nav').getByRole('link', { name: 'Export' }).click();
  await page.getByRole('button', { name: /select backup file/i }).click();
  const modal = page.locator('.fixed', { hasText: /Import from Backup/i });
  await modal.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
  await modal.locator('input[type="password"]').fill(PASSPHRASE);
  await modal.getByRole('button', { name: /^Import$/ }).click();
  await expect(page.getByText(/Backup restored/i)).toBeVisible();
}

async function onboardWithoutEncryption(page: Page): Promise<void> {
  await installTauriMock(page);
  await page.goto('/');
  await page.getByText(/Somewhere else/i).click();
  await page.getByRole('button', { name: /Continue/i }).click();
  await page.getByLabel(/Skip encryption/i).check();
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('nav')).toBeVisible();
}

test.describe('Vault safety', () => {
  test('an unreadable vault shows an explanation and a retry, never the create screen', async ({ page }) => {
    await onboardUser(page, PASSPHRASE);
    await setVaultReadError(page, { reason: 'not-downloaded', message: 'Operation timed out (os error 60)' });
    await page.goto('/');

    await expect(page.getByText("ForwardScribe can't open your binder file")).toBeVisible();
    await expect(page.getByText('/mock/e2e-vault-dir')).toBeVisible();
    await expect(page.getByText(/os error 60/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Binder' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Try Again' }).click();
    await expect(page.getByText("ForwardScribe can't open your binder file")).toBeVisible();

    await setVaultReadError(page, null);
    await page.getByRole('button', { name: 'Try Again' }).click();
    await page.locator('input[type="password"]').fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.locator('nav')).toBeVisible();
  });

  test('restoring a backup never changes whether the binder is encrypted', async ({ browser }) => {
    test.slow();
    const plain = await (await browser.newContext()).newPage();
    await onboardWithoutEncryption(plain);
    const plainBackup = await exportBackup(plain);

    const encrypted = await (await browser.newContext()).newPage();
    await onboardUser(encrypted, PASSPHRASE);
    const encryptedBackup = await exportBackup(encrypted);

    await restoreBackup(encrypted, plainBackup);
    expect(await vaultIsEncryptedOnDisk(encrypted)).toBe(true);
    await expect(encrypted.getByText(/This binder isn't encrypted/)).toHaveCount(0);

    await restoreBackup(plain, encryptedBackup);
    expect(await vaultIsEncryptedOnDisk(plain)).toBe(false);
    await expect(plain.getByText(/This binder isn't encrypted/)).toBeVisible();
  });

  test('an edit that cannot be saved stays, says so, and survives locking until it can be', async ({ page }) => {
    const unsaved = page.getByRole('alert').filter({ hasText: "Your latest changes aren't saved" });
    await onboardUser(page, PASSPHRASE);
    await setVaultWriteError(page, 'No space left on device');
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await page.getByPlaceholder(BINDER_TITLE).fill('Renamed while full');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(unsaved).toBeVisible();

    await page.getByRole('button', { name: 'Try Saving Again' }).click();
    await expect(unsaved).toContainText('No space left on device');

    // A backup still works, and isn't reported as failed because the vault can't be saved.
    await exportBackup(page);
    await expect(page.getByText('Encrypted backup exported successfully')).toBeVisible();

    await page.getByRole('button', { name: 'Lock' }).click();
    await expect(unsaved).toBeVisible();
    await page.locator('input[type="password"]').fill(PASSPHRASE);
    await setVaultWriteError(page, null);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.locator('nav')).toBeVisible();
    await expect(unsaved).toHaveCount(0);

    await page.goto('/');
    await page.locator('input[type="password"]').fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByPlaceholder(BINDER_TITLE)).toHaveValue('Renamed while full');
  });

  test('closing the window saves first, and asks before losing an edit that cannot be saved', async ({ page }) => {
    await onboardUser(page, PASSPHRASE);
    await setVaultWriteError(page, 'No space left on device');
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await page.getByPlaceholder(BINDER_TITLE).fill('Renamed while full');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: "Your latest changes aren't saved" })).toBeVisible();

    await setDialogAnswer(page, 'Cancel');
    await requestClose(page);
    await expect.poll(async () => (await dialogMessages(page)).at(-1)).toContain("couldn't be saved: No space left on device");
    expect(await windowIsClosed(page)).toBe(false);

    const asked = (await dialogMessages(page)).length;
    await setVaultWriteError(page, null);
    await requestClose(page);
    await expect.poll(() => windowIsClosed(page)).toBe(true);
    expect(await dialogMessages(page)).toHaveLength(asked);

    await page.goto('/');
    await page.locator('input[type="password"]').fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByPlaceholder(BINDER_TITLE)).toHaveValue('Renamed while full');
  });

  // In a real browser, because the bug was a render landing between two key listeners.
  test('Escape closes a form', async ({ page }) => {
    await onboardUser(page, PASSPHRASE);
    await page.locator('nav').getByRole('link', { name: 'Notes' }).click();
    await page.getByRole('button', { name: /Add Note/i }).first().click();
    const field = page.getByPlaceholder('Note title');
    await field.fill('Half-typed note');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
  });

  test('settling a conflict shows the version chosen and keeps a half-filled form', async ({ page }) => {
    const title = page.getByPlaceholder(BINDER_TITLE);
    await onboardUser(page, PASSPHRASE);
    await addConflictCopy(page, 'vault 2.enc');
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await title.fill('Renamed here');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Binder name updated')).toBeVisible();

    await page.locator('nav').getByRole('link', { name: 'Notes' }).click();
    await page.getByRole('button', { name: /Add Note/i }).first().click();
    const field = page.getByPlaceholder('Note title');
    await field.fill('Half-typed note');
    await focusWindow(page);
    await expect(page.getByText('Sync Conflict Detected')).toBeVisible();
    await expect(field).toBeHidden();
    await page.getByRole('button', { name: 'Keep This Version' }).click();

    await expect(page.getByText('Sync Conflict Detected')).toHaveCount(0);
    await expect(field).toBeVisible();
    await expect(field).toHaveValue('Half-typed note');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.locator('nav').getByRole('link', { name: 'Settings' }).click();
    await expect(title).toHaveValue(BINDER_TITLE);
  });
});
