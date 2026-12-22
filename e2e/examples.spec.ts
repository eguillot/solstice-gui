import { expect, test } from '@playwright/test';

// AUD-09: the example menu, on a real installation with STL parts.
test('opens MICROSOL-R from the example menu', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByRole('combobox', { name: 'Load example' });
  await menu.selectOption('microsolr');
  await expect(
    page.locator('.sg-tree__label').filter({ hasText: 'parab_trough_e' }).first(),
  ).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  // Back on its title: the same scene can be chosen again.
  await expect(menu).toHaveValue('');
});
