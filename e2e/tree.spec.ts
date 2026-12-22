import { expect, test } from '@playwright/test';

// The outline tree: instances closed, definitions one double-click away, groups.

test('opens instances, goes to definitions and groups by kind', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const labels = page.locator('.sg-tree__label');
  const selected = page.locator('.sg-tree__label--selected');
  const reflectors = labels.filter({ hasText: /^\W*reflector/ });
  await expect(reflectors).toHaveCount(1); // the template's

  await page.getByRole('button', { name: 'Expand instances' }).click();
  await expect(reflectors).toHaveCount(3);
  await page.getByRole('button', { name: 'Collapse instances' }).click();
  await expect(reflectors).toHaveCount(1);

  // The marker of a line toggles it; its label selects, twice goes to the definition.
  const instance = labels.filter({ hasText: /^\W*pivot/ }).first();
  await instance.dblclick();
  await expect(selected).toContainText('heliostat');
  await expect(page.locator('.sg-props')).toContainText('5/template');
  await page
    .locator('summary', { has: instance })
    .last()
    .click({ position: { x: 5, y: 8 } });
  await expect(reflectors).toHaveCount(2);

  await page.getByRole('button', { name: '*mirror' }).first().click();
  await expect(selected).toContainText('mirror');

  await page.getByRole('checkbox', { name: 'Group by kind' }).check();
  await expect(page.locator('.sg-tree-group h3')).toHaveText([
    'Sun',
    'Materials',
    'Geometries',
    'Templates',
    'Entities',
  ]);
  expect(errors).toEqual([]);
});
