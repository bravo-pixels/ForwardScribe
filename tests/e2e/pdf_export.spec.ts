import { test, expect, type Page } from '@playwright/test';
import { onboardUser } from './helpers';
import { dialogMessages, savedFiles, setDialogAnswer } from './tauri-mock';
import { pdfText } from '../pdf-text';

async function goTo(page: Page, name: RegExp) {
  await page.locator('nav').getByRole('link', { name }).first().click();
}

// An Input/TextArea wrapper: the label isn't associated with its control, so find
// the field by the wrapper that contains its exact label text.
function field(page: Page, label: string) {
  return page.locator('div.w-full', { has: page.locator('label', { hasText: new RegExp(`^${label}$`) }) }).locator('input, textarea').first();
}

async function generatePdf(page: Page): Promise<string> {
  const previousCount = (await savedFiles(page)).length;
  await page.getByRole('button', { name: /Generate PDF/i }).click();
  await expect.poll(async () => (await savedFiles(page)).length).toBe(previousCount + 1);
  const pdf = (await savedFiles(page)).at(-1)!;
  expect(pdf.suggestedName).toMatch(/^forwardscribe-.*\.pdf$/);
  return pdfText(pdf.bytes.toString('latin1'));
}

test.describe('PDF export (catastrophic-failure fallback)', () => {
  test('renders content entered through the UI and honours per-section high-sensitivity choices', async ({ page }) => {
    test.slow();
    await onboardUser(page, 'PdfExportPass123!');

    // Security & Recovery: backup codes marked high (checkbox unchecked), recovery notes normal.
    await goTo(page, /Security & Recovery/i);
    await page.getByPlaceholder(/Google: 1234-5678/).fill('E2E-BACKUP-CODES');
    await page.locator('#backupCodesSensitivity').uncheck();
    await page.getByPlaceholder(/Google: 1234-5678/).locator('xpath=ancestor::div[contains(@class,"rounded")][1]').getByRole('button', { name: 'Save' }).click();
    await page.getByPlaceholder(/Recovery phone numbers/).fill('E2E-RECOVERY-NOTES');
    await page.getByPlaceholder(/Recovery phone numbers/).locator('xpath=ancestor::div[contains(@class,"rounded")][1]').getByRole('button', { name: 'Save' }).click();

    // Financial: a high-sensitivity crypto entry (via the picker case added in this
    // phase) and a normal bank account.
    await goTo(page, /Financial/i);
    await page.getByRole('button', { name: 'Add Item' }).first().click();
    await page.locator('.fixed').getByRole('button', { name: /Cryptocurrency/ }).click();
    await page.getByPlaceholder('e.g., Bitcoin, Ethereum').fill('E2E-CRYPTO-HIGH');
    await page.locator('.fixed select').last().selectOption('high');
    await page.locator('.fixed').getByRole('button', { name: 'Save' }).click();

    await page.getByRole('button', { name: 'Add Item' }).first().click();
    await page.locator('.fixed').getByRole('button', { name: /Bank Accounts/ }).click();
    await field(page, 'Institution').fill('E2E-BANK-NORMAL');
    await page.locator('.fixed').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('E2E-BANK-NORMAL')).toBeVisible();

    // Export: one block per section with high content, both unchecked by default.
    await goTo(page, /Export/i);
    const financialBlock = page.getByTestId('high-sensitivity-financial');
    const recoveryBlock = page.getByTestId('high-sensitivity-securityRecovery');
    await expect(financialBlock).toContainText('1 high-sensitivity item will be excluded');
    await expect(recoveryBlock).toContainText('1 high-sensitivity item will be excluded');
    await expect(page.locator('[data-testid^="high-sensitivity-"]')).toHaveCount(2);
    await expect(page.locator('#include-high-financial')).not.toBeChecked();
    await expect(page.locator('#include-high-securityRecovery')).not.toBeChecked();

    // Default export: both sections' high content withheld, everything else present.
    let text = await generatePdf(page);
    expect(text).toContain('E2E-BANK-NORMAL');
    expect(text).toContain('E2E-RECOVERY-NOTES');
    expect(text).not.toContain('E2E-CRYPTO-HIGH');
    expect(text).not.toContain('E2E-BACKUP-CODES');

    // Include Financial, keep Security & Recovery excluded.
    await page.locator('#include-high-financial').check();
    await expect(financialBlock).toContainText('will be included');
    await expect(recoveryBlock).toContainText('will be excluded');
    text = await generatePdf(page);
    expect(text).toContain('E2E-CRYPTO-HIGH');
    expect(text).toContain('E2E-BANK-NORMAL');
    expect(text).toContain('E2E-RECOVERY-NOTES');
    expect(text).not.toContain('E2E-BACKUP-CODES');
    expect(text).toContain('High-sensitivity: not included in this printout.');

    // The audit log records the per-section choice for the second export.
    await goTo(page, /Audit Log/i);
    await expect(page.getByText('Exported PDF document (high-sensitivity content included for 1 of 2 sections)')).toBeVisible();
    await expect(page.getByText('Financial: 1 high-sensitivity item included')).toBeVisible();
    await expect(page.getByText('Security & Recovery: 1 high-sensitivity item excluded').first()).toBeVisible();
  });

  test('prints names in other alphabets, and asks before saving without a character it cannot print', async ({ page }) => {
    await onboardUser(page, 'PdfExportPass123!');
    const addNote = async (title: string) => {
      await goTo(page, /^Notes/i);
      await page.getByRole('button', { name: /Add Note/i }).first().click();
      await page.getByPlaceholder('Note title').fill(title);
      await page.locator('.fixed').getByRole('button', { name: /Save|Add/ }).last().click();
      await expect(page.getByText(title)).toBeVisible();
    };
    await addNote('Łukasz Żółć, Мария Иванова');
    await goTo(page, /Export/i);
    expect(await generatePdf(page)).toContain('Łukasz Żółć, Мария Иванова');
    expect(await dialogMessages(page)).toEqual([]);

    await addNote('Call 李雷 first');
    await goTo(page, /Export/i);
    await setDialogAnswer(page, 'Cancel');
    await page.getByRole('button', { name: /Generate PDF/i }).click();
    await expect.poll(async () => (await dialogMessages(page)).at(-1)).toContain('• Call 李雷 first');
    expect(await savedFiles(page)).toHaveLength(1);

    await setDialogAnswer(page, 'Ok');
    expect(await generatePdf(page)).toContain('Call □□ first');
  });
});
