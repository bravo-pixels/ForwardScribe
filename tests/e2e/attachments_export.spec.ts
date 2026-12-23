import { test, expect, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { onboardUser } from './helpers';
import { savedFiles } from './tauri-mock';

async function goTo(page: Page, name: RegExp) {
  await page.locator('nav').getByRole('link', { name }).first().click();
}

async function addDocument(page: Page, title: string, file: { name: string; mimeType: string; buffer: Buffer }, high = false) {
  await goTo(page, /Documents/i);
  await page.getByRole('button', { name: 'Add Document' }).first().click();
  const form = page.locator('.fixed');
  await form.locator('input:not([type="file"])').first().fill(title);
  if (high) await form.locator('select').last().selectOption('high');
  await form.locator('input[type="file"]').setInputFiles(file);
  await expect(form.getByText(file.name)).toBeVisible();
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('button', { name: file.name })).toBeVisible();
}

async function exportFiles(page: Page) {
  const previousCount = (await savedFiles(page)).length;
  await page.getByRole('button', { name: 'Export Attached Files…' }).click();
  await expect.poll(async () => (await savedFiles(page)).length).toBe(previousCount + 1);
  const zip = (await savedFiles(page)).at(-1)!;
  expect(zip.suggestedName).toMatch(/^forwardscribe-attachments-\d{4}-\d{2}-\d{2}\.zip$/);
  return unzipSync(zip.bytes);
}

test('exports attached files as one ZIP, following the PDF\'s high-sensitivity choice', async ({ page }) => {
  await onboardUser(page);
  const scan = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
  await addDocument(page, 'House deed', { name: 'Übergabe.jpg', mimeType: 'image/jpeg', buffer: scan });
  await addDocument(page, 'Private letter', { name: 'letter.txt', mimeType: 'text/plain', buffer: Buffer.from('for later') }, true);

  await goTo(page, /Export/i);
  const summary = page.getByTestId('attachments-summary');
  await expect(summary).toContainText('1 file to export, 4.9 KB in total');
  await expect(summary).toContainText('1 file left out');
  // The message names the box, the line and the checkbox, so they have to exist as named.
  await expect(summary).toContainText('High-sensitivity content box under PDF Export');
  await expect(page.getByText('High-sensitivity content', { exact: true })).toBeVisible();
  await expect(page.getByTestId('high-sensitivity-documents')).toContainText(/Documents.*Include anyway/);

  let files = await exportFiles(page);
  expect(Object.keys(files).sort()).toEqual(['House deed/Übergabe.jpg', 'README.txt']);
  expect(Buffer.from(files['House deed/Übergabe.jpg']).equals(scan)).toBe(true);
  expect(strFromU8(files['README.txt'])).toContain('THESE FILES HAVE NO PASSWORD');
  await expect(page.getByText('Attached files exported successfully')).toBeVisible();

  await page.locator('#include-high-documents').check();
  await expect(summary).toContainText('2 files to export');
  files = await exportFiles(page);
  expect(strFromU8(files['Private letter/letter.txt'])).toBe('for later');

  await goTo(page, /Audit Log/i);
  await expect(page.getByText('Exported 1 attached file (1 high-sensitivity left out)')).toBeVisible();
  await expect(page.getByText('Exported 2 attached files')).toBeVisible();
});
