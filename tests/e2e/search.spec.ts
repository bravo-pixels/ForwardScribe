import { test, expect } from '@playwright/test';
import { onboardUser } from './helpers';

test('finds an entry from another page and goes to it, past a filter', async ({ page }) => {
  await onboardUser(page);
  const nav = page.locator('nav');
  await nav.getByRole('link', { name: 'Notes' }).first().click();
  await page.getByRole('button', { name: 'Add Note' }).first().click();
  await page.locator('form input, .fixed input').first().fill('Boat key');
  await page.locator('.fixed textarea').first().fill('Hanging in the café cupboard');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Boat key')).toBeVisible();

  const search = async () => {
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByLabel('Search your binder').fill('CAFE boat');
    await page.getByRole('button', { name: /^Boat key/ }).click();
    await expect(page.locator('[data-search-highlight]')).toContainText('Boat key');
    await expect(page.locator('[data-search-highlight]')).toBeInViewport();
  };

  // Already on the page, with its own filter hiding the note.
  await page.locator('main input').first().fill('something else');
  await expect(page.getByText('Boat key')).toBeHidden();
  await search();

  await nav.getByRole('link', { name: 'Financial' }).first().click();
  await search();
  expect(page.url()).not.toMatch(/boat|cafe/i);
});
