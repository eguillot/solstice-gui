import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const PROJECT = resolve('tests/fixtures/project');
const problems = (page: Page) => page.locator('.sg-diag--error, .sg-diag--warning');
const node = (page: Page, text: string) =>
  page.locator('.sg-tree__label', { hasText: text }).first();

/** Drop files or folders of the disk on the middle of the page, as a user does. */
async function drop(page: Page, paths: string[]): Promise<void> {
  // Loading the 3D view blocks the page: Chromium then drops nothing.
  await expect(page.locator('canvas')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 400, data });
}

test('opens a dropped folder: the scene, its STL and its normal map', async ({ page }) => {
  await page.goto('/');
  await drop(page, [PROJECT]);
  await expect(node(page, 'wedge')).toBeVisible();
  await expect(page.locator('.sg-toolbar__file')).toContainText('project/plant.yaml');
  await expect(problems(page)).toHaveCount(0);

  // Solstice would run from the scene's folder.
  await expect(page.locator('.sg-toolbar__run select')).toHaveValue('project');
});

test('adds the missing files to a scene opened alone', async ({ page }) => {
  await page.goto('/');
  await drop(page, [`${PROJECT}/meshes`]);
  await expect(page.getByRole('alert')).toContainText('No .yaml scene');

  await drop(page, [`${PROJECT}/plant.yaml`]);
  await expect(problems(page)).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(problems(page).nth(0)).toContainText('STL not found: "meshes/wedge.stl"');
  await expect(problems(page).nth(1)).toContainText('PPM not found: "maps/flat.ppm"');

  await drop(page, [`${PROJECT}/meshes`, `${PROJECT}/maps`]);
  await expect(problems(page)).toHaveCount(0);
  await expect(node(page, 'wedge')).toBeVisible();
});

test('opens a folder with its button', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[webkitdirectory]').setInputFiles(PROJECT);
  await expect(node(page, 'wedge')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
});
