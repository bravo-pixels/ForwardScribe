import { test } from '@playwright/test';
import { startWithDemoData, openSection } from './helpers';

// Recorded as video; tests/screenshots/README.md turns it into pics/demo.gif.
test.use({ deviceScaleFactor: 1, video: { mode: 'on', size: { width: 1280, height: 800 } } });

test('demo walkthrough', async ({ page }) => {
  await startWithDemoData(page, { slow: true });
  await page.waitForTimeout(1500);
  for (const section of [/Contacts/i, /Documents/i, /Financial/i, /Emergency/i]) {
    await openSection(page, section);
    await page.waitForTimeout(1300);
  }
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByLabel('Search your binder').pressSequentially('verizon', { delay: 90 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1800);
  await openSection(page, /Export/i);
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: /Generate PDF/i }).hover();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Generate PDF/i }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Lock/i }).click();
  await page.waitForTimeout(1500);
});
