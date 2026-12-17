import { test, expect } from '@playwright/test';
import { onboardUser } from './helpers';
import { focusWindow, replaceVault } from './tauri-mock';

test.describe('Lock Screen & Session', () => {
  test('should lock the binder and require passphrase to re-enter', async ({ page }) => {
    // 1. Onboard
    await onboardUser(page, 'LockPass123!');

    // 2. Trigger Lock
    const lockButton = page.getByRole('button').filter({ hasText: /Lock|Log out|Logout/i }).first();
    await lockButton.click();

    // 3. Verify we are back at the unlock screen
    await expect(page.getByAltText('ForwardScribe')).toBeVisible();
    // Unlock screens generally only have one password input, vs two for setup
    await expect(page.locator('input[type="password"]')).toHaveCount(1);

    // 4. Unlock with correct passphrase
    await page.locator('input[type="password"]').first().fill('LockPass123!');
    await page.locator('button[type="submit"]').click();

    // 5. Verify back in dashboard
    await expect(page.locator('nav')).toBeVisible();
  });

  // The user is on some page when this happens, and it must not leave them looking at nothing.
  test('goes to the unlock screen from every page when the app locks by itself', async ({ page }) => {
    test.slow();
    await onboardUser(page, 'LockPass123!');
    const links = page.locator('nav').first().getByRole('link');
    const paths = await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')!));
    expect(paths).toContain('/settings');

    for (const path of paths) {
      await test.step(path, async () => {
        await page.locator(`nav a[href="${path}"]`).first().click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));

        // A changed vault that this session's passphrase can't open.
        const vault = await replaceVault(page, (bytes) => {
          bytes[bytes.length - 1] ^= 1;
          return bytes;
        });
        await focusWindow(page);
        await expect(page.getByText('Your vault file has changed')).toBeVisible();

        await replaceVault(page, () => vault);
        await page.locator('input[type="password"]').fill('LockPass123!');
        await page.getByRole('button', { name: 'Unlock' }).click();
        await expect(page.locator('nav')).toBeVisible();
      });
    }
  });
});
