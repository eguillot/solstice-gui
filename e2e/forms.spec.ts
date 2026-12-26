import { expect, test } from '@playwright/test';

// M3: forms generated from the schema patch the YAML text (ADR 0002, 0007).

test('edits an entity transform from the form, with validation and undo', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const tree = page.locator('.sg-tree');
  const room = tree.locator('.sg-tree__label', { hasText: 'control_room' });
  await room.click();

  const x = page.getByRole('textbox', { name: 'translation x' });
  await expect(x).toHaveValue('-20');
  await x.fill('-25.5');
  await expect(page.locator('.sg-toolbar__edited')).toBeVisible();

  // Not a number: an error linking to the spec, the YAML keeps the last valid value.
  const rotZ = page.getByRole('textbox', { name: 'rotation z' });
  await rotZ.fill('abc');
  await expect(page.getByRole('alert')).toContainText('must be a decimal number');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText('transform: {translation: [-25.5, -10, 0]}');

  // Moving the cursor away, then clicking the selected node again brings it back.
  await page.locator('.cm-line', { hasText: 'transform: {translation: [-25.5' }).click();
  await expect(page.locator('.cm-lineNumbers .cm-activeLineGutter')).toHaveText('87');
  await room.click();
  await expect(page.locator('.cm-lineNumbers .cm-activeLineGutter')).toHaveText('84');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(editor).toContainText('transform: {translation: [-20, -10, 0]}');
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('switches the sun shape from the form, nothing invented', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page
    .locator('.sg-tree__label')
    .filter({ hasText: /^\W*sun\b/ })
    .first()
    .click();

  const shape = page.getByRole('combobox', { name: 'shape' });
  await expect(shape).toHaveValue('pillbox');
  await shape.selectOption('gaussian');
  // The new shape's required parameter is blank, and reported until filled in.
  const stdDev = page.getByRole('textbox', { name: 'std_dev' });
  await expect(stdDev).toHaveValue('');
  await expect(page.getByText('missing required parameter `std_dev`').first()).toBeVisible();
  await expect(stdDev).toHaveAttribute('aria-invalid', 'true');
  await stdDev.fill('0.2');
  await expect(stdDev).not.toHaveAttribute('aria-invalid');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText('gaussian: { std_dev: 0.2 }');

  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(editor).toContainText('pillbox: {half_angle: 0.2664}');
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('turns a reflectivity into a spectrum pasted from a spreadsheet', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page
    .locator('.sg-tree__label')
    .filter({ hasText: /^\W*concrete/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Edit reflectivity per wavelength' }).click();

  // Spreadsheet text: header, `;` separators, decimal commas, wavelengths in nm.
  await page
    .getByRole('textbox', { name: 'Paste reflectivity from a spreadsheet' })
    .fill('nm;R\n300;0,25\n800;0,35\n2500;0,4');
  const panel = page.getByRole('group', { name: 'Import into reflectivity' });
  await expect(panel).toContainText('3 point(s) read');
  await expect(panel.getByRole('checkbox')).toBeChecked(); // nm → µm proposed
  await panel.getByRole('button', { name: /^Replace/ }).click();

  await expect(page.getByRole('textbox', { name: 'reflectivity wavelength 3' })).toHaveValue('2.5');
  await expect(page.getByRole('img', { name: /3 point\(s\) from 0.3 to 2.5 µm/ })).toBeVisible();

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText(
    'matte: {reflectivity: [{wavelength: 0.3, data: 0.25}, {wavelength: 0.8, data: 0.35}, {wavelength: 2.5, data: 0.4}]}',
  );
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(editor).toContainText('matte: {reflectivity: 0.3}');
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('makes a material double-sided and back, nothing else changed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page
    .locator('.sg-tree__label')
    .filter({ hasText: /^\W*concrete/ })
    .first()
    .click();
  const sides = page.getByRole('combobox', { name: 'sides' });
  await expect(sides).toHaveValue('single');
  await sides.selectOption('double');
  await expect(page.getByRole('combobox', { name: 'front descriptor' })).toHaveValue('matte');
  await expect(page.getByRole('combobox', { name: 'back descriptor' })).toHaveValue('matte');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText('front:');
  await page.getByRole('tab', { name: 'Properties' }).click();
  await page.getByRole('combobox', { name: 'sides' }).selectOption('front');
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('renames an entity, warned about the pivot targets naming it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page
    .locator('.sg-tree__label', { hasText: /^\W*tower\b/ })
    .first()
    .click();
  const name = page.getByRole('textbox', { name: 'name' });
  await expect(name).toHaveValue('tower');
  await expect(page.getByText(/Named by pivot targets/)).toContainText('tower.receiver.aim');
  await name.fill('mast.1');
  await expect(page.getByRole('alert')).toContainText('invalid character `.`');
  await name.fill('mast');
  await expect(page.getByText(/Still naming/)).toContainText('tower.receiver.aim');
  await expect(page.locator('.sg-tree__label', { hasText: /^\W*mast\b/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("edits the heliostat pivot's spacing and target from the form", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  // The template's own pivot: the first zx_pivot of the tree.
  await page
    .locator('.sg-tree__label', { hasText: /^\W*zx_pivot/ })
    .first()
    .click();
  await expect(page.getByRole('textbox', { name: 'anchor' })).toHaveValue('tower.receiver.aim');
  await page.getByRole('textbox', { name: 'spacing' }).fill('0.1');
  await page.getByRole('combobox', { name: 'target' }).selectOption('sun');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText('target: {sun: *sun}');
  await expect(editor).toContainText('spacing: 0.1');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("edits the facet's polyclips from the form", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  // The shared facet's plane, the first plane object of the tree.
  await page
    .locator('.sg-tree__label', { hasText: /^\W*plane/ })
    .first()
    .click({ position: { x: 25, y: 8 } }); // the name, not the tag
  await expect(page.getByRole('textbox', { name: 'vertex 1 x' })).toHaveValue('-2');
  await page.getByRole('textbox', { name: 'vertex 1 x' }).fill('-2.5');
  await page.getByRole('button', { name: 'Add SUB' }).click();
  await page.getByRole('combobox', { name: 'contour' }).nth(1).selectOption('circle');
  await page.getByRole('textbox', { name: 'radius' }).fill('0.5');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText(
    '- {operation: AND, vertices: [[-2.5, -1.5], [-2, 1.5], [2, 1.5], [2, -1.5]]}',
  );
  await expect(editor).toContainText('- {operation: SUB, circle: { radius: 0.5 }}');
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('adds and removes a normal map from the material form', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  // The concrete material: a single matte descriptor.
  await page
    .locator('.sg-tree__label')
    .filter({ hasText: /^\W*concrete/ })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'path' }).fill('concrete.ppm');
  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText(
    'matte: {reflectivity: 0.3, normal_map: { path: concrete.ppm }}',
  );
  await page.getByRole('tab', { name: 'Properties' }).click();
  await page.getByRole('button', { name: 'Remove normal_map' }).click();
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});
