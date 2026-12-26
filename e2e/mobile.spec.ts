import { expect, test, type Locator, type Page } from '@playwright/test';

// Phones and tablets (docs/ROADMAP.md): focus modes, nothing covering the 3D view.

const isPhone = (page: Page) => size(page).width < 700;

function size(page: Page) {
  const s = page.viewportSize();
  if (!s) throw new Error('no viewport size');
  return s;
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element not rendered');
  return b;
}

test('loads the example by touch and gives the 3D view most of the screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect(page.locator('.sg-tree__label', { hasText: 'control_room' })).toBeAttached();

  const viewport = size(page);
  const canvas = page.locator('canvas');
  if (isPhone(page)) {
    // Compact: the 3D view alone, diagnostics folded to one line, options folded to a button.
    await expect(page.locator('.sg-panel--left')).toBeHidden();
    await expect
      .poll(async () => (await box(canvas)).height)
      .toBeGreaterThan(0.8 * viewport.height);
    await expect.poll(async () => (await box(canvas)).width).toBe(viewport.width);
    await expect(page.locator('.sg-diag').first()).toBeHidden();
    await expect(page.getByLabel('Tint back faces')).toBeHidden();
    await page.getByLabel('View options').tap();
    await expect(page.getByLabel('Tint back faces')).toBeVisible();
  } else {
    // Tablet: tree and properties beside the 3D view.
    await expect(page.locator('.sg-panel--left')).toBeVisible();
    await expect.poll(async () => (await box(canvas)).width).toBeGreaterThan(0.6 * viewport.width);
  }
  expect(errors).toEqual([]);
});

test('switches between the text panes and the 3D view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.getByRole('button', { name: 'Text' }).tap();
  await expect(page.locator('canvas')).toBeHidden();
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).tap();
  await expect(page.locator('.sg-props__source')).toContainText('name: control_room');

  await page.getByRole('button', { name: '3D' }).tap();
  await expect(page.locator('.sg-panel--left')).toBeHidden();
  await expect
    .poll(async () => (await box(page.locator('canvas'))).height)
    .toBeGreaterThan(0.8 * size(page).height);
  // On a phone there is no room for "Both".
  await expect(page.getByRole('button', { name: 'Both' })).toHaveCount(isPhone(page) ? 0 : 1);
});

test('controls are large enough for fingers', async ({ page }) => {
  await page.goto('/');
  for (const control of [
    page.getByRole('button', { name: 'Text' }),
    page.getByRole('button', { name: '3D' }),
    page.getByRole('combobox', { name: 'Load example' }),
    page.getByRole('combobox', { name: 'Theme' }),
  ]) {
    const b = await box(control);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  // Fields: 16 px text as well, or iOS zooms in on them.
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.getByRole('button', { name: 'Text' }).click();
  const find = page.getByRole('searchbox', { name: 'Find by name' });
  await find.fill('reflector');
  await find.press('Enter');
  // A line scrolled to from below stops under the field, not behind it.
  await page.getByRole('button', { name: '*concrete' }).first().click();
  const bar = await box(page.locator('.sg-tree-find'));
  const line = page.locator('.sg-tree__label--selected');
  await expect(line).toContainText('concrete');
  expect((await box(line)).y).toBeGreaterThanOrEqual(bar.y + bar.height);
  for (const field of [find, page.getByRole('textbox', { name: 'name' }).first()]) {
    expect((await box(field)).height).toBeGreaterThanOrEqual(44);
    const size = await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  }
});
