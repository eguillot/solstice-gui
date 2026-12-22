import { expect, test } from '@playwright/test';

// M5: duplicate and delete from the properties of the selected node.
test('duplicates and deletes an entity, and refuses a template in use', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const labels = page.locator('.sg-tree__label');
  const towers = labels.filter({ hasText: /^\W*tower/ });
  const selected = page.locator('.sg-tree__label--selected');
  const duplicate = page.getByRole('button', { name: 'Duplicate' });
  const remove = page.getByRole('button', { name: 'Delete' });

  await towers.first().click();
  await duplicate.click();
  await expect(towers).toHaveCount(2);
  await expect(selected).toContainText('tower_2');
  await remove.click();
  await expect(towers).toHaveCount(1);
  await expect(selected).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(towers).toHaveCount(2);

  await labels
    .filter({ hasText: /^\W*heliostat.*template/ })
    .first()
    .click();
  await remove.click();
  await expect(page.locator('.sg-props').getByRole('alert')).toContainText('*heliostat (2 times)');

  // Inside an instance, the text is the template's: the usual choice comes first.
  await page.getByRole('button', { name: 'Expand instances' }).click();
  await labels
    .filter({ hasText: /^\W*reflector/ })
    .last()
    .click();
  await expect(remove).toBeDisabled();
  await page.getByRole('button', { name: 'Edit all usages' }).click();
  await expect(remove).toBeEnabled();
});

test('adds an instance of a template and an empty child', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const selected = page.locator('.sg-tree__label--selected');
  await page.getByRole('combobox', { name: 'Add entity' }).selectOption({ label: 'heliostat' });
  await expect(selected).toContainText('heliostat_1');
  await expect(page.locator('.sg-tag--alias', { hasText: '*heliostat' })).toHaveCount(3);
  // Its position is ready to fill in.
  await expect(page.getByText('translation', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Add child' }).selectOption({ label: 'Empty entity' });
  await expect(selected).toContainText('entity_1');
  await expect(page.getByRole('combobox', { name: 'Add child' })).toHaveValue('');
});
