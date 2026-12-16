import { test, expect } from '@playwright/test';
import { onboardUser } from './helpers';

// Renamed from the original "(IndexedDB)" title: since the Phase 3 storage swap,
// persistence goes through vault.enc (via Tauri IPC, mocked in tests/e2e/tauri-mock.ts),
// not the browser's IndexedDB. The previous version of this test exercised a language
// switcher that no longer exists (removed in Phase 7 Task 7, English-only) — rewritten
// to exercise a real, still-existing feature (adding a contact) as the persisted change.
test.describe('Data Persistence (vault.enc)', () => {
  test('should persist newly created data across browser reloads', async ({ page }) => {
    // 1. Onboard into a new binder
    await onboardUser(page, 'PersistentPass123!');

    // 2. Add a contact — a real change that gets saved to vault.enc
    await page.locator('nav').getByRole('link').filter({ hasText: /Contacts/i }).first().click();
    await page.getByRole('button', { name: /Add Contact/i }).first().click();

    const contactName = 'Persistence Test Contact';
    // The Name field's <label> isn't programmatically associated with its <input>
    // (no htmlFor/id), so getByLabel() can't find it — target the modal's first
    // text input instead, which is the Name field.
    const modal = page.locator('.fixed', { hasText: /Add Contact/i });
    await modal.locator('input').first().fill(contactName);
    await modal.getByRole('button', { name: /^Save$/i }).click();

    await expect(page.getByText(contactName)).toBeVisible();

    // Saves are debounced 500ms (vault-storage.ts's scheduleVaultWrite); the real app
    // flushes any pending write when the window closes (onCloseRequested), but that's
    // Tauri-window-specific and not something this mock simulates. A page.goto() below
    // is a hard navigation with no equivalent flush, so give the debounce time to land
    // first — representing a user who didn't quit within the same instant they typed.
    await page.waitForTimeout(600);

    // 3. Navigate back to root (simulating closing the app and reopening it later)
    await page.goto('/');

    // 4. Since we lost the in-memory session, we must unlock it again
    await expect(page.getByAltText('ForwardScribe')).toBeVisible();
    await page.locator('input[type="password"]').first().fill('PersistentPass123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('nav')).toBeVisible();

    // 5. Assert the contact survived the reload
    await page.locator('nav').getByRole('link').filter({ hasText: /Contacts/i }).first().click();
    await expect(page.getByText(contactName)).toBeVisible();
  });
});
