import { expect, test, type Page } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

const app = (page: Page) => page.locator('.solstice-gui');
const menu = (page: Page) => page.getByRole('combobox', { name: 'Theme' });
const DAY = 'rgb(255, 255, 255)';
const NIGHT = 'rgb(22, 24, 29)';

test('follows the system as it changes, until a theme is chosen, and remembers it', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(menu(page)).toHaveValue('system');
  await expect(app(page)).toHaveCSS('background-color', DAY);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(app(page)).toHaveCSS('background-color', NIGHT);

  await menu(page).selectOption('light');
  await expect(app(page)).toHaveCSS('background-color', DAY);
  await expect(page.locator('body')).toHaveCSS('background-color', DAY);
  await page.reload();
  await expect(menu(page)).toHaveValue('light');
  await expect(app(page)).toHaveCSS('background-color', DAY);

  await menu(page).selectOption('system');
  await expect(app(page)).toHaveCSS('background-color', NIGHT);
});

test('changes the 3D view and the YAML pane, keeping the camera and the selection', async ({
  page,
}) => {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const canvas = page.locator('canvas');
  await settled(page, draws);
  await canvas.hover();
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -240);
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await page.getByRole('tab', { name: 'YAML' }).click();
  const pane = page.locator('.cm-editor');
  await expect(pane).toHaveCSS('background-color', NIGHT);
  const cursor = await page.locator('.cm-activeLine').textContent();
  await settled(page, draws);
  const night = await viewOf(page);

  await menu(page).selectOption('light');
  await expect(pane).toHaveCSS('background-color', DAY);
  await settled(page, draws);
  const day = await viewOf(page);
  // The background, in a corner of the view: #1d2026, then #eceff4 (red channel), perhaps with a line of the grid.
  expect(night[0]).toBeLessThan(0x1d + 20);
  expect(day[0]).toBeGreaterThan(0xec - 20);
  await expect(page.locator('.sg-tree__label--selected')).toHaveText(/control_room/);
  expect(await page.locator('.cm-activeLine').textContent()).toBe(cursor);

  // Night again gives the same image: the camera and the selection have not moved.
  await menu(page).selectOption('dark');
  await settled(page, draws);
  expect(change(night, await viewOf(page))).toBeLessThan(10);
});
