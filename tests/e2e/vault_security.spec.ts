import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installTauriMock, archivedVaultCount } from './tauri-mock';

// A vault written by 1.2.1 (format 1, PBKDF2 at 100,000 rounds).
const FORMAT_1_VAULT = readFileSync('tests/fixtures/vault-format-1.enc').toString('base64');
const PASSPHRASE = 'fixture passphrase 1.2.1';

async function vaultFirstByte(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('__tauri_mock_state__') ?? '{}');
    return atob(state.vaultBytesBase64).charCodeAt(0);
  });
}

async function unlock(page: Page) {
  await page.locator('input[type="password"]').first().fill(PASSPHRASE);
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('nav')).toBeVisible();
}

test.describe('Vault security upgrade', () => {
  test('a 1.2.1 vault opens, then upgrades from Settings only when asked', async ({ page }, testInfo) => {
    await installTauriMock(page);
    await page.goto('/');
    await page.evaluate((vault) => {
      // The mock's full state, as if 1.2.1 had already set up this vault folder.
      const state = {
        vaultDir: '/fake/vault',
        vaultBytesBase64: vault,
        vaultWritten: true,
        vaultMtime: 1,
        providerName: null,
        providerTipShown: true,
        savedFiles: [],
        dialogAnswer: 'Ok',
        dialogMessages: [],
        archivedVaultCount: 0,
      };
      localStorage.setItem('__tauri_mock_state__', JSON.stringify(state));
    }, FORMAT_1_VAULT);
    await page.reload();

    await unlock(page);
    await page.locator('nav').getByRole('link', { name: /Settings/i }).first().click();
    const button = page.getByRole('button', { name: 'Upgrade Vault Security' });
    await expect(button).toBeVisible();
    expect(await vaultFirstByte(page)).toBe(1);
    await page.getByText('Stronger protection is available').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('settings-before-upgrade.png') });

    await button.click();
    await expect(page.getByText('Key protection: 600,000 rounds.')).toBeVisible();
    await expect(button).toHaveCount(0);
    expect(await archivedVaultCount(page)).toBe(1);
    await expect.poll(() => vaultFirstByte(page)).toBe(2);
    await page.screenshot({ path: testInfo.outputPath('settings-after-upgrade.png') });

    // The upgraded vault opens again with the same passphrase.
    await page.getByRole('button', { name: 'Lock' }).click();
    await unlock(page);
    await page.locator('nav').getByRole('link', { name: /Settings/i }).first().click();
    await expect(page.getByText('Key protection: 600,000 rounds.')).toBeVisible();
  });
});
