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

test('builds an entity from nothing: shape, material, primary', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const selected = page.locator('.sg-tree__label--selected');
  const errors = page.locator('.sg-props .sg-field__error');
  await page.getByRole('combobox', { name: 'Add entity' }).selectOption({ label: 'Empty entity' });
  await page.getByRole('combobox', { name: 'Add object' }).selectOption('sphere');
  await expect(selected).toContainText('sphere');
  await expect(errors).toHaveCount(2); // radius and material
  await page.getByRole('textbox', { name: 'radius' }).fill('3');
  await page.getByRole('combobox', { name: 'material' }).selectOption('*concrete');
  await expect(errors).toHaveCount(0);
  await page.locator('.sg-tree__label', { hasText: 'entity_1' }).click();
  await expect(errors).toHaveCount(1);
  await page.getByRole('textbox', { name: 'primary' }).fill('0');
  await expect(errors).toHaveCount(0);
  await expect(page.getByText(/^▾?\s*1 info/)).toBeVisible();
  // One geometry only: the menu is now on the geometry.
  await expect(page.getByRole('combobox', { name: 'Add object' })).toHaveCount(0);
});

test('adds a shared material made of a shared medium and uses it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const selected = page.locator('.sg-tree__label--selected');
  const errors = page.locator('.sg-props .sg-field__error');
  const shared = page.getByRole('combobox', { name: 'Add shared' });
  await shared.selectOption('medium');
  await expect(selected).toContainText('medium_1');
  await expect(errors).toHaveCount(2);
  await page.getByRole('textbox', { name: 'refractive_index' }).fill('1.5');
  await page.getByRole('textbox', { name: 'extinction' }).fill('0');
  await expect(errors).toHaveCount(0);
  await shared.selectOption('material dielectric');
  await expect(selected).toContainText('material_1');
  await expect(errors).toHaveCount(2);
  await page.getByRole('combobox', { name: 'medium_i' }).selectOption('*medium_1');
  await page.getByRole('combobox', { name: 'medium_t' }).selectOption('*medium_1');
  await expect(errors).toHaveCount(0);
  await expect(page.getByText(/^▾?\s*1 info/)).toBeVisible();
  // Used by the material: not deleted.
  await page.locator('.sg-tree__label', { hasText: 'medium_1' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(errors).toContainText('*medium_1 (2 times)');
});

test('fills a shared spectrum and gives it to a mirror', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const errors = page.locator('.sg-props .sg-field__error');
  await page.getByRole('combobox', { name: 'Add shared' }).selectOption('spectrum');
  await expect(errors).toContainText('an empty spectrum');
  await page.getByLabel('Paste spectrum from a spreadsheet').fill('0.3\t0.9\n0.8\t0.95');
  await page.getByRole('button', { name: /^Replace/ }).click();
  await expect(errors).toHaveCount(0);
  await page.locator('.sg-tree__label', { hasText: 'concrete' }).first().click();
  await page.getByRole('button', { name: 'Edit reflectivity per wavelength' }).click();
  await page.getByRole('combobox', { name: 'spectrum' }).selectOption('*spectrum_1');
  await expect(page.getByRole('textbox', { name: 'reflectivity data 1' })).toHaveValue('0.9');
  await expect(errors).toHaveCount(0);
});

test('renames an anchor with its aliases', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.locator('.sg-tree__label', { hasText: 'concrete' }).first().click();
  const name = page.getByRole('textbox', { name: 'Anchor name' });
  await name.fill('mirror');
  await expect(page.locator('.sg-props')).toContainText('&mirror is already in the file');
  await name.fill('cement');
  await name.press('Enter');
  await expect(page.locator('.sg-tree__label--selected')).toContainText('cement');
  await expect(page.locator('.sg-tag', { hasText: '*cement' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.sg-tag', { hasText: '*concrete' })).toHaveCount(2);
});
