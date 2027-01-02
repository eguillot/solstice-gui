import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { change, countDraws, settled, viewOf } from './view';

// ADR 0010: heliostats on, in standby or disabled, one by one or all at once.

const open = async (page: Page, text: string, name = 'field.yaml') => {
  await page.goto('/');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name, mimeType: 'text/yaml', buffer: Buffer.from(text) });
  await page.locator('.sg-tree__label').first().waitFor({ state: 'attached' }); // on a phone, the 3D view comes first
};
const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');
const form = (page: Page, name = 'Heliostat') => page.getByRole('form', { name, exact: true });
const line = (page: Page, name: string) =>
  page.locator('.sg-tree__label', { hasText: new RegExp(`^\\W*${name}`) }).first();

test('one heliostat disabled, duplicated, turned on and deleted', async ({ page }) => {
  await open(page, FIXTURE);
  await line(page, 'line_2').click();
  const panel = form(page);
  await expect(panel).toContainText('Now on');
  await panel.getByLabel('Disabled').check();
  await panel.getByLabel('Rest direction').selectOption('south');
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now disabled, south');
  const selected = page.locator('.sg-tree__label--selected');
  await expect(selected).toContainText('line_2');
  await expect(page.getByLabel('Heliostat states legend')).toHaveText(/disabled/);

  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(selected).toContainText('line_4');
  await expect(panel).toContainText('Now disabled, south');
  await panel.getByLabel('On', { exact: true }).check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now on');

  await line(page, 'line_2').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(line(page, 'line_2')).toHaveCount(0);
  await expect(page.getByLabel('Heliostat states legend')).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('the whole field at once, in one step, with a color for each state', async ({ page }) => {
  const draws = await countDraws(page);
  await open(page, FIXTURE);
  await settled(page, draws);
  const before = await viewOf(page);
  const panel = form(page, 'Heliostats');
  await expect(panel).toContainText('8 on');
  await panel.getByLabel('Standby', { exact: true }).check();
  const apply = panel.getByRole('button', { name: 'Apply to all 8' });
  await expect(apply).toBeDisabled();
  await panel.getByLabel('Standby aim').selectOption('point');
  for (const [axis, value] of [
    ['x', '50'],
    ['y', '0'],
    ['z', '95'],
  ])
    await panel.getByLabel(`Standby point ${axis}`).fill(value ?? '');
  await apply.click();
  await expect(panel).toContainText('8 standby');
  await settled(page, draws);
  expect(change(before, await viewOf(page))).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(panel).toContainText('8 on');
});

test('a heliostat edited while off is not turned on without asking', async ({ page }) => {
  await open(page, FIXTURE);
  await line(page, 'line_1').click();
  const panel = form(page);
  await panel.getByLabel('Disabled').check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now disabled, up');
  await page.getByRole('textbox', { name: 'translation x' }).fill('11');
  await panel.getByLabel('On', { exact: true }).check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('the change would be lost');
  await panel.getByRole('button', { name: 'Change it anyway' }).click();
  await expect(panel).toContainText('Now on');
});

/** Opens the solar tower, with the mode to select several heliostats. */
const openTower = async (page: Page) => {
  const draws = await countDraws(page);
  await open(page, readFileSync('examples/solar-tower.yaml', 'utf8'), 'tower.yaml');
  await settled(page, draws);
  await page.getByRole('button', { name: 'Select several heliostats' }).click();
  return draws;
};
const bar = (page: Page) => page.getByRole('group', { name: 'Select several heliostats' });
const counted = async (page: Page) => parseInt(await bar(page).getByRole('status').innerText());
/** A drag through points given as shares of the view. */
const drag = async (page: Page, points: [number, number][]) => {
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no view');
  for (const [i, [x, y]] of points.entries()) {
    await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 4 });
    if (i === 0) await page.mouse.down();
  }
  await page.mouse.up();
};

for (const mode of ['fly', 'orbit']) {
  test(`heliostats selected in a rectangle and a lasso, ${mode}`, async ({ page }) => {
    const draws = await openTower(page);
    await page.getByLabel('Navigation').selectOption(mode);
    await settled(page, draws);
    const before = await viewOf(page);
    await drag(page, [
      [0.02, 0.98],
      [0.5, 0.15],
    ]);
    await expect.poll(() => counted(page)).toBeGreaterThan(10);
    const half = await counted(page);
    expect(half).toBeLessThan(393);
    await bar(page).getByRole('button', { name: 'Lasso' }).click();
    await bar(page).getByRole('button', { name: 'Take out' }).click();
    // Ends where it starts: not a click on what is there.
    const loop: [number, number][] = [
      [0.3, 0.3],
      [0.45, 0.5],
      [0.3, 0.8],
      [0.1, 0.5],
      [0.3, 0.3],
    ];
    await drag(page, loop);
    await expect.poll(() => counted(page)).toBeLessThan(half);
    await page.keyboard.down('Shift');
    await drag(page, loop);
    await page.keyboard.up('Shift');
    await expect.poll(() => counted(page)).toBe(half);

    // The camera has not moved.
    await bar(page).getByRole('button', { name: 'Clear' }).click();
    await settled(page, draws);
    expect(change(before, await viewOf(page))).toBeLessThan(3);
    await page.getByRole('button', { name: 'Select several heliostats' }).click();
    await expect(bar(page)).toHaveCount(0);
    await drag(page, [
      [0.5, 0.5],
      [0.7, 0.6],
    ]);
    await expect.poll(async () => change(before, await viewOf(page))).toBeGreaterThan(5); // it moves again
  });
}

test('heliostats selected in the tree change state together', async ({ page }) => {
  await open(page, FIXTURE);
  await line(page, 'line_1').click();
  await line(page, 'line_3').click({ modifiers: ['ControlOrMeta'] });
  const panel = form(page, 'Heliostats');
  await expect(panel).toContainText('2 heliostats selected');
  await page.getByRole('checkbox', { name: 'Select several' }).check();
  await line(page, 'own_1').click();
  await line(page, 'line_1').click();
  await expect(panel).toContainText('line_3, own_1');
  await panel.getByLabel('Disabled').check();
  await panel.getByRole('button', { name: 'Apply to these 2' }).click();
  await expect(panel).toContainText('2 disabled');
  await expect(page.locator('.sg-tree__label--selected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(panel).toContainText('2 on');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('one finger draws, two move the camera', async ({ page }) => {
    const draws = await openTower(page);
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no view');
    const client = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y], id) => ({
          x: box.x + x * box.width,
          y: box.y + y * box.height,
          id,
        })),
      });
    const before = await viewOf(page);
    await touch('touchStart', [0.05, 0.72]); // above the joystick
    await touch('touchMove', [0.3, 0.6]);
    await touch('touchMove', [0.9, 0.3]);
    await touch('touchEnd');
    await expect.poll(() => counted(page)).toBeGreaterThan(5);
    await bar(page).getByRole('button', { name: 'Clear' }).click();
    await settled(page, draws);
    expect(change(before, await viewOf(page))).toBeLessThan(3);

    await touch('touchStart', [0.3, 0.5]);
    await touch('touchStart', [0.3, 0.5], [0.6, 0.5]);
    await touch('touchMove', [0.4, 0.7], [0.7, 0.7]);
    await touch('touchEnd');
    expect(await counted(page)).toBe(0);
    await expect.poll(async () => change(before, await viewOf(page))).toBeGreaterThan(5);
  });
});
