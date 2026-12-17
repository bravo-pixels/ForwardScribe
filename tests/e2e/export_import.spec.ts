import { test, expect } from '@playwright/test';
import { onboardUser } from './helpers';
import { archivedVaultCount, dialogMessages, savedFiles, setDialogAnswer } from './tauri-mock';

test.describe('Export and Import', () => {
  test('should successfully export data and restore it from JSON', async ({ page }) => {
    test.slow(); // Export/Import flows can be slightly slower

    // 1. Onboard and set up data
    await onboardUser(page, 'ExportPass123!');
    await page.setViewportSize({ width: 1200, height: 600 });

    // 2. Navigate to Settings or Export page
    const settingsLink = page.locator('nav').getByRole('link').filter({ hasText: /Settings|Export/i }).first();
    await settingsLink.click();

    // First click the card button to open the modal
    await page.getByRole('button', { name: /create backup/i }).first().click();
    
    // The modal requires a passphrase to be entered before 'Export' is enabled
    // The Modal component uses a generic div layout, so we target by heading text
    const modal = page.locator('.fixed', { hasText: /export/i });
    await expect(modal).toBeVisible();
    await modal.locator('input[type="password"]').first().fill('ExportPass123!');
    await modal.locator('input[type="password"]').nth(1).fill('ExportPass123!');

    // Now click the exact export confirmation button inside the modal and wait for the mocked Save As write
    await modal.getByRole('button', { name: /export/i }).click();
    await expect.poll(async () => (await savedFiles(page)).length).toBe(1);
    const [backup] = await savedFiles(page);
    expect(backup.suggestedName).toContain('.json');
    // The button is near the bottom of the page, and the message is at the top.
    await expect(page.getByText('Encrypted backup exported successfully')).toBeInViewport();

    // 4. To fully test restore, we ideally wipe IDB and reload, but Playwright Contexts do this naturally.
    // In this test, we verify the JSON structure instead of a full restore since file picker inputs are complex
    // to mock without a specific test ID.
    const contents = JSON.parse(backup.bytes.toString('utf8'));
    // A new binder starts at 600,000 PBKDF2 rounds, so its backups are version 2 and record that.
    expect(contents.version).toBe(2);
    expect(contents.data.iterations).toBe(600000);
    expect(contents.data).toBeTruthy();

    // 5. Restore it. Declining the confirmation must leave the vault alone.
    await page.getByRole('button', { name: /select backup file/i }).click();
    const importModal = page.locator('.fixed', { hasText: /Import from Backup/i });
    await importModal.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup.bytes });
    await importModal.locator('input[type="password"]').fill('ExportPass123!');
    const importButton = importModal.getByRole('button', { name: /^Import$/ });

    await setDialogAnswer(page, 'Cancel');
    await importButton.click();
    await expect.poll(async () => (await dialogMessages(page)).length).toBe(1);
    await expect(importButton).toBeEnabled();
    expect(await archivedVaultCount(page)).toBe(0);

    // Accepting it keeps a copy of the current vault, then replaces it.
    await setDialogAnswer(page, 'Ok');
    await importButton.click();
    await expect(page.getByText(/Backup restored/i)).toBeInViewport();
    expect(await archivedVaultCount(page)).toBe(1);
    await expect.poll(async () => (await dialogMessages(page)).at(-1)).toContain('restored from backup.json');
  });
});
