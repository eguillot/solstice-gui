import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// M3 alias policy: a node reached through `*alias` is edited for all usages
// or copied here, by the user's choice.

const EXAMPLE = readFileSync('examples/heliostat-field.yaml', 'utf8');

test('copies the heliostat template into H1, then edits H1 alone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const tree = page.locator('.sg-tree');
  const labels = tree.locator('.sg-tree__label');
  const template = labels.filter({ hasText: /^\W*heliostat/ });
  const pivots = labels.filter({ hasText: /^\W*pivot/ });
  await expect(pivots).toHaveCount(2); // H1's and H2's usages
  await expect(template.locator('.sg-tag')).toHaveText('×2');
  await pivots.first().click({ position: { x: 25, y: 8 } }); // the name, not the tag

  // Shared: read-only until a choice is made.
  const z = page.getByRole('textbox', { name: 'translation z' });
  await expect(z).toHaveValue('3');
  await expect(z).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Copy *heliostat here' }).click();

  // H1 now holds its own copy; H2 still uses the template.
  await expect(template.locator('.sg-tag')).toHaveText('×1');
  await expect(tree.locator('.sg-tag', { hasText: '*heliostat' })).toHaveCount(1);
  await expect(z).not.toHaveAttribute('readonly', '');
  await z.fill('4');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ]);
  expect(readFileSync(await download.path(), 'utf8')).toBe(
    EXAMPLE.replace(
      `    name: H1
    transform: {translation: [-15, 60, 0]}
    children: [*heliostat]
`,
      `    name: H1
    transform: {translation: [-15, 60, 0]}
    children:
      - name: pivot
        transform: {translation: [0, 0, 4]}        # pivot height above ground
        zx_pivot:
          target: {anchor: tower.receiver.aim}
        children:
        - name: reflector
          # zx_pivot reflects with local +Y as normal; the facet's normal is +Z.
          transform: {rotation: [-90, 0, 0]}
          primary: 1
          geometry: *facet
`,
    ),
  );

  // The facet inside the copy is still shared: edit it for all usages.
  const facets = tree.locator('.sg-tree__label').filter({ hasText: /^\W*plane\s*\*mirror/ });
  await facets.nth(1).click({ position: { x: 25, y: 8 } }); // the name, not the tag
  await page.getByRole('button', { name: 'Edit all usages' }).click();
  await expect(page.getByRole('group', { name: 'Shared node' })).toContainText('&facet');
  expect(errors).toEqual([]);
});
