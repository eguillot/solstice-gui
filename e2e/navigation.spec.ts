import { expect, test, type Page } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

// Fly and Orbit in the 3D view (issue #117).

async function openField(page: Page) {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect(page.locator('canvas')).toBeVisible();
  await settled(page, draws);
  return draws;
}
const navigation = (page: Page) => page.getByRole('combobox', { name: 'Navigation' });

test('flies by default; changing the mode does not move the view; home gives it back', async ({
  page,
}) => {
  const draws = await openField(page);
  const first = await viewOf(page);
  await expect(navigation(page)).toHaveValue('fly');

  // Look around: the camera turns on itself.
  const canvas = page.locator('canvas');
  await canvas.hover();
  await page.mouse.down();
  await page.mouse.move(600, 300, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -500);
  await settled(page, draws);
  const moved = await viewOf(page);
  expect(change(first, moved)).toBeGreaterThan(30);

  for (const mode of ['orbit', 'fly', 'orbit', 'fly']) {
    await navigation(page).selectOption(mode);
    await settled(page, draws);
    expect(change(moved, await viewOf(page))).toBeLessThan(3);
  }

  for (const mode of ['fly', 'orbit']) {
    await navigation(page).selectOption(mode);
    await canvas.hover();
    await page.mouse.wheel(0, -500);
    await settled(page, draws);
    await page.getByRole('button', { name: 'Home view' }).click();
    await settled(page, draws);
    expect(change(first, await viewOf(page))).toBeLessThan(10);
  }
});

test('the keys fly in the view, and only there; images stop when they are released', async ({
  page,
}) => {
  const draws = await openField(page);
  const first = await viewOf(page);
  const find = page.getByRole('searchbox', { name: 'Find by name' });
  await find.press('w');
  await settled(page, draws);
  await expect(find).toHaveValue('w');
  expect(change(first, await viewOf(page))).toBeLessThan(3);
  await find.fill('');

  const canvas = page.locator('canvas');
  await canvas.click({ position: { x: 300, y: 600 } });
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  await page.keyboard.up('w');
  await settled(page, draws);
  const moved = await viewOf(page);
  expect(change(first, moved)).toBeGreaterThan(30);

  // An edit keeps the view reached with the keys.
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('.sg-tree__label', { hasText: 'mirror' }).first().click();
  await settled(page, draws);
  const back = await viewOf(page);
  await page.getByRole('button', { name: 'Home view' }).click();
  await settled(page, draws);
  expect(change(moved, back)).toBeLessThan(change(moved, await viewOf(page)) / 2);
});

test('a click selects, a drag that looks around does not', async ({ page }) => {
  const draws = await openField(page);
  const selected = page.locator('.sg-tree__label--selected');
  const canvas = page.locator('canvas');
  const tower = { x: 262, y: 470 };
  const area = await canvas.boundingBox();
  if (!area) throw new Error('no view');
  // The scene follows the pointer: the drag also ends on the tower.
  await canvas.hover({ position: tower });
  await page.mouse.down();
  await page.mouse.move(area.x + tower.x + 60, area.y + tower.y, { steps: 4 });
  await page.mouse.up();
  await settled(page, draws);
  await expect(selected).toHaveCount(0);
  await canvas.click({ position: { ...tower, x: tower.x + 60 } });
  await expect(selected).toContainText('cylinder');
});

test('the joystick, chosen in the menu, moves with the mouse', async ({ page }) => {
  const draws = await openField(page);
  const first = await viewOf(page);
  const stick = page.locator('.sg-fly-pad__stick');
  await expect(stick).toHaveCount(0);
  await navigation(page).selectOption('Fly + joystick');
  await settled(page, draws);
  for (const control of [stick, page.getByRole('button', { name: 'Up' })]) {
    const before = await viewOf(page);
    await control.hover({ position: { x: 26, y: 10 } });
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    await settled(page, draws); // it stops once released
    expect(change(before, await viewOf(page))).toBeGreaterThan(30);
  }
  await page.getByRole('button', { name: 'Home view' }).click();
  await settled(page, draws);
  expect(change(first, await viewOf(page))).toBeLessThan(10);
});
