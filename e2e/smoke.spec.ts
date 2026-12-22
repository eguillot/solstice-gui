import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('loads the example, renders, selects and exports byte for byte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');

  const tree = page.locator('.sg-tree');
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room' })).toBeVisible();
  await expect(tree.locator('.sg-tree__label', { hasText: 'H2' })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();

  // Tree → properties
  await tree.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await expect(page.locator('.sg-props__source')).toContainText(
    'stl: {path: assets/control-room.stl}',
  );

  // Diagnostics: the example only has informational messages (M4 pending).
  await expect(page.locator('.sg-diag--error')).toHaveCount(0);
  await expect(page.locator('.sg-diag--warning')).toHaveCount(0);

  // Export is identical to the bundled example.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ]);
  const exported = readFileSync((await download.path()) ?? '');
  expect(exported.equals(readFileSync('examples/heliostat-field.yaml'))).toBe(true);

  // STL paths follow Solstice: relative to the run folder (Q5), no guessing.
  const runDir = page.getByLabel('Run folder');
  await expect(runDir).toHaveValue('examples');
  await runDir.selectOption('examples/assets');
  await expect(page.locator('.sg-diag--warning')).toContainText(
    'looked for "examples/assets/assets/control-room.stl"',
  );
  await runDir.selectOption('examples');
  await expect(page.locator('.sg-diag--warning')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('reports YAML syntax errors with a line number', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type=file][multiple]')
    .setInputFiles('tests/fixtures/invalid-syntax.yaml');
  await expect(page.locator('.sg-diag--error').first()).toContainText('line');
});

test('selects an anchor hidden inside geometry (markers are drawn on top)', async ({ page }) => {
  const yaml =
    '- sun: {dni: 1}\n' +
    '- entity:\n' +
    '    name: receiver\n' +
    '    anchors: [{name: aim, position: [0, 0, 0]}]\n' +
    '    primary: 0\n' +
    '    geometry: [{material: {matte: {reflectivity: 0.5}}, cuboid: {size: [4, 4, 4]}}]\n';
  await page.goto('/');
  await page
    .locator('input[type=file][multiple]')
    .setInputFiles({ name: 'inside.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml) });
  await expect(page.locator('.sg-tree__label', { hasText: 'aim' })).toBeVisible();
  // The camera frames the cuboid: its centre, where the anchor is, is the canvas centre.
  // Retry the click until the camera has framed the scene (no fixed wait).
  await expect
    .poll(async () => {
      await page.locator('canvas').click(); // clicks the centre
      return page
        .locator('.sg-props__source')
        .textContent({ timeout: 500 })
        .catch(() => '');
    })
    .toContain('name: aim');
});

test('sets the sun direction of the run without editing the file', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  // spec: solstice-format.md#pivots — pivots rest until the direction is set.
  const rest = page.getByText('2 pivot(s) shown in their rest orientation', { exact: false });
  await expect(rest).toHaveCount(1);
  await page.getByLabel('azimuth', { exact: true }).fill('225');
  await page.getByLabel('elevation', { exact: true }).fill('35');
  await expect(page.getByText('solstice -D225,35')).toBeVisible();
  await expect(rest).toHaveCount(0);
  const legend = page.getByRole('list', { name: 'Pivot rays legend' });
  await expect(legend).toContainText('reflected');
  await page.getByLabel('Pivot rays', { exact: true }).uncheck();
  await expect(legend).toHaveCount(0);
  await page.getByLabel('elevation', { exact: true }).fill('95');
  await expect(page.getByRole('alert')).toContainText('elevation must be in [0, 90] degrees');
  // The direction is a command-line option: the YAML is untouched.
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);
  expect(errors).toEqual([]);
});
