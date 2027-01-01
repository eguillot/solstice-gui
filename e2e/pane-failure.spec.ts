import { expect, test } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

// Issue #122: a 3D view that fails or stops leaves the rest of the editor alone.

test('a 3D view that fails keeps the edits, and can be tried again', async ({ page }) => {
  await page.addInitScript(() => {
    // The browser has WebGL 2 (the first, detached canvas) but refuses the view's.
    const canvas = HTMLCanvasElement.prototype as unknown as {
      getContext: (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => unknown;
    };
    const get = canvas.getContext;
    canvas.getContext = function (kind, ...rest) {
      const refused = this.isConnected && !('allowed' in window) && kind.startsWith('webgl');
      return refused ? null : get.call(this, kind, ...rest);
    };
  });
  await page.goto('/');
  const note = page.locator('.sg-viewport').getByRole('alert');
  await expect(note).toContainText('The 3D view has failed');
  await expect(note).toContainText('WebGL');

  // Another scene is tried anew, fails again, and is there to edit.
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  const name = page.getByRole('textbox', { name: 'name' });
  await name.fill('office');
  await name.press('Enter');
  await expect(note).toContainText('The 3D view has failed');

  await page.evaluate(() => Object.assign(window, { allowed: true }));
  await note.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(note).toHaveCount(0);
  await expect(page.locator('.sg-tree__label', { hasText: 'office' })).toBeVisible();
});

test('says when the browser takes the graphics memory back, until it returns', async ({ page }) => {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await settled(page, draws);
  const before = await viewOf(page);
  const note = page.locator('.sg-viewport').getByRole('alert');
  const context = await page.evaluateHandle(() =>
    document.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context'),
  );

  await context.evaluate((c) => c?.loseContext());
  await expect(note).toContainText('The 3D view has stopped');
  await context.evaluate((c) => c?.restoreContext());
  await expect(note).toHaveCount(0);
  await settled(page, draws);
  expect(change(before, await viewOf(page))).toBeLessThan(1);

  // It does not return: another view.
  await context.evaluate((c) => c?.loseContext());
  await note.getByRole('button', { name: 'Try again' }).click();
  await expect(note).toHaveCount(0);
  await settled(page, draws);
  expect(change(before, await viewOf(page))).toBeLessThan(10);
});

test('a 3D view whose file does not arrive asks to reload the page', async ({ page }) => {
  await page.route(/\/Viewport-[^/]*\.js/, (route) => route.abort());
  await page.goto('/');
  const note = page.locator('.sg-viewport').getByRole('alert');
  await expect(note).toContainText('could not be loaded');
  await expect(note).toContainText('reload the page');
  await expect(note.getByRole('button')).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect(page.locator('.sg-tree__label', { hasText: 'control_room' })).toBeVisible();
  await expect(note).toContainText('could not be loaded');
});

test('a YAML editor whose file does not arrive keeps the unsaved edits', async ({ page }) => {
  await page.route(/\/YamlEditor-[^/]*\.js/, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  const name = page.getByRole('textbox', { name: 'name' });
  await name.fill('office');
  await name.press('Enter');

  await page.getByRole('tab', { name: 'YAML' }).click();
  const note = page.locator('.sg-panel--right').getByRole('alert');
  await expect(note).toContainText('The YAML editor could not be loaded');
  await expect(note).toContainText('reload the page');
  await expect(page.locator('canvas')).toBeVisible();

  await page.getByRole('tab', { name: 'Properties' }).click();
  await expect(name).toHaveValue('office');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const chunks = await (await download).createReadStream().then((r) => r.toArray());
  expect(Buffer.concat(chunks as Buffer[]).toString()).toContain('name: office');
});
