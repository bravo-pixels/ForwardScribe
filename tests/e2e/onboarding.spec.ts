import { test, expect } from '@playwright/test';
import { installTauriMock } from './tauri-mock';

test.describe('Onboarding and Authentication', () => {
  test('should setup a new passphrase and load dashboard', async ({ page }) => {
    await installTauriMock(page);

    // 1. Navigate to local dev server
    await page.goto('/');

    // 2. Assert land on the vault-location screen (Phase 9 provider picker) first
    await expect(page.getByAltText('ForwardScribe')).toBeVisible();
    await page.getByText(/Somewhere else/i).click();
    await page.getByRole('button', { name: /Continue/i }).click();

    // 3. Now on the create-binder screen
    await expect(page.getByAltText('ForwardScribe')).toBeVisible();

    // 4. Fill passphrase fields (using generic input selectors to bypass i18n text changes)
    await page.locator('input[type="password"]').first().fill('SuperSecure123!');
    await page.locator('input[type="password"]').nth(1).fill('SuperSecure123!');

    // 5. Submit form
    await page.locator('button[type="submit"]').click();

    // 6. Verify successful onboarding (should see Dashboard content)
    // The logout button and primary layout navigation are reliable indicators
    await expect(page.locator('nav')).toBeVisible();
  });
});
