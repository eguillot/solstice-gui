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
  await instance.dblclick({ position: { x: 25, y: 8 } }); // the name, not the tag
  await expect(selected).toContainText('heliostat');
  await expect(page.locator('.sg-props')).toContainText('5/template');
  await page
    .locator('summary', { has: instance })
    .last()
    .click({ position: { x: 5, y: 8 } });
  await expect(reflectors).toHaveCount(2);

  await page.getByRole('button', { name: '*mirror' }).first().click();
  await expect(selected).toContainText('mirror');

  // Find: into the closed instances, and the keyboard stays in the field.
  const find = page.getByRole('searchbox', { name: 'Find by name' });
  await find.fill('reflector');
  await expect(page.locator('.sg-tree-find__count')).toHaveText('3');
  await find.press('Shift+Enter');
  await expect(page.locator('.sg-tree-find__count')).toHaveText('3 of 3');
  await expect(selected).toContainText('reflector');
  await expect(selected).toBeInViewport();
  await expect(find).toBeFocused();

  // On a short window the field stays in reach, and does not cover the line found.
  await page.setViewportSize({ width: 1280, height: 520 });
  for (const key of ['Enter', 'Enter', 'Shift+Enter', 'Shift+Enter']) {
    await find.press(key);
    await expect(find).toBeInViewport({ ratio: 1 });
    const field = await find.boundingBox();
    await expect
      .poll(async () => (await selected.boundingBox())?.y)
      .toBeGreaterThanOrEqual((field?.y ?? 0) + (field?.height ?? 0));
  }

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

// A field of 300 heliostats, each with 3 lines: only the lines in view are in the page.
const FIELD = [
  '- material: &m {mirror: {reflectivity: 0.9, slope_error: 0}}',
  ...Array.from(
    { length: 300 },
    (_, i) =>
      `- entity: {name: H${i}, transform: {translation: [${i}, 0, 0]}, ` +
      'geometry: [{sphere: {radius: 0.4}, material: *m}]}',
  ),
].join('\n');

test('draws the lines in view of a large scene, and keeps the keyboard going', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'f.yaml', mimeType: 'text/yaml', buffer: Buffer.from(FIELD) });
  const labels = page.locator('.sg-tree__label');
  const selected = page.locator('.sg-tree__label--selected');
  const panel = page.locator('.sg-panel--left');
  const line = (name: string) => labels.filter({ hasText: new RegExp(`^\\W*${name}$`) });
  await expect(line('H0')).toBeVisible();
  expect(await labels.count()).toBeLessThan(150);

  // Scrolled, the lines in view are there at once, in the panel's whole height.
  for (const at of [0.5, 1, 0.2]) {
    const blank = await panel.evaluate(async (e, at) => {
      e.scrollTop = at * (e.scrollHeight - e.clientHeight);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const { left, top } = e.getBoundingClientRect();
      return [80, 200, 320, e.clientHeight - 20].filter(
        (y) => !document.elementFromPoint(left + 60, top + y)?.closest('.sg-tree > li'),
      );
    }, at);
    expect(blank).toEqual([]);
    expect(await labels.count()).toBeLessThan(150);
  }

  // The end of the list is its last line.
  await panel.evaluate((e) => (e.scrollTop = e.scrollHeight));
  await expect(line('H299')).toBeInViewport();

  // Selected from elsewhere, a line far away comes into view.
  const find = page.getByRole('searchbox', { name: 'Find by name' });
  await find.fill('H150');
  await find.press('Enter');
  await expect(selected).toHaveText(/H150/);
  await expect(selected).toBeInViewport({ ratio: 1 });

  // Tab goes from line to line past the ones drawn at first; Enter opens and closes.
  const summary = page.locator('summary', { has: line('H150') });
  await summary.focus();
  for (let i = 0; i < 150; i++) await page.keyboard.press('Tab');
  const focused = page.locator('.sg-tree summary:focus, .sg-tree button:focus');
  await expect(focused).toBeInViewport();
  // Three stops for each heliostat: its line, its geometry and the tag of its material.
  await expect(focused).toHaveText(/H200/);
  await page.keyboard.press('Enter');
  await expect(page.locator('details:not([open])', { has: line('H200') })).toBeInViewport();

  // The line with the focus stays in the page while the panel scrolls elsewhere.
  await panel.evaluate((e) => (e.scrollTop = 0));
  await expect(line('H0')).toBeInViewport();
  await expect(focused).toHaveText(/H200/);
  expect(errors).toEqual([]);
});
