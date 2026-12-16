import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { savedFiles } from '../e2e/tauri-mock';
import { OUT, startWithDemoData, openSection } from './helpers';

test('README screenshots', async ({ page }) => {
  await startWithDemoData(page, { shoot: true });
  await page.screenshot({ path: `${OUT}/dashboard.png` });

  await openSection(page, /Contacts/i);
  await page.screenshot({ path: `${OUT}/contacts.png` });

  await openSection(page, /Financial/i);
  await page.screenshot({ path: `${OUT}/financial.png` });

  await openSection(page, /Export/i);
  await page.screenshot({ path: `${OUT}/export.png` });

  // The PDF runbook itself, saved for conversion to an image (see README.md here).
  await page.getByRole('button', { name: /Generate PDF/i }).click();
  await expect.poll(async () => (await savedFiles(page)).length).toBeGreaterThan(0);
  const pdf = (await savedFiles(page)).at(-1)!;
  writeFileSync('test-results/screenshots/runbook.pdf', pdf.bytes);
});
