import { expect, test, type Page } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

test('draws only when something changes, and keeps the camera of the user', async ({ page }) => {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  const idle = await settled(page, draws);

  // The user zooms in.
  await canvas.hover();
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -240);
  expect(await settled(page, draws)).toBeGreaterThan(idle);
  const zoomed = await viewOf(page);

  // An edit draws the change…
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await settled(page, draws);
  expect(change(zoomed, await viewOf(page))).toBeGreaterThan(50);
  // …and undoing it gives the same view back: the camera has not moved.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('.sg-tree__label', { hasText: 'mirror' }).first().click();
  await settled(page, draws);
  expect(change(zoomed, await viewOf(page))).toBeLessThan(10);
});

test('draws again when the view is shown after an edit made while hidden', async ({ page }) => {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await settled(page, draws);
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(page.locator('canvas')).toBeHidden();
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const hidden = await draws();
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect.poll(draws).toBeGreaterThan(hidden);
});

// review #77: nothing is drawn while hidden, so the scene must be measured without a frame.
// The scenes are opened as files, without their STL files.
for (const [first, second, label] of [
  ['heliostat-field', 'microsolr', 'pt_reflector'],
  ['microsolr', 'heliostat-field', 'control_room'],
] as const) {
  test(`frames ${second} loaded while the view is hidden`, async ({ page }) => {
    const draws = await countDraws(page);
    const load = async (hidden: boolean) => {
      await page.goto('/');
      const file = page.locator('input[type=file]').first();
      await file.setInputFiles(`examples/${first}.yaml`);
      await settled(page, draws);
      if (hidden) await page.getByRole('button', { name: 'Text', exact: true }).click();
      await file.setInputFiles(`examples/${second}.yaml`);
      await page.locator('.sg-tree__label', { hasText: label }).first().waitFor();
      if (hidden) await page.getByRole('button', { name: 'Both', exact: true }).click();
      await settled(page, draws);
      return viewOf(page);
    };
    const shown = await load(false);
    expect(change(shown, await load(true))).toBeLessThan(10);
  });
}

const scene = (geometry: string, z = 0) =>
  `- sun: {dni: 1000}
- entity:
    name: thing
    primary: 0
    transform: {translation: [0, 0, ${z}], rotation: [0, 0, 0]}
    geometry:
      - material: {matte: {reflectivity: 0.5}}
        ${geometry}
`;
const open = async (page: Page, text: string) => {
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'scene.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) });
  await page.locator('.sg-tree__label', { hasText: 'thing' }).waitFor();
};

// issue #84: the angle depended on the camera left by the previous scene.
test('frames a scene the same way, opened first or after others', async ({ page }) => {
  const draws = await countDraws(page);
  const tower = scene('cuboid: {size: [10, 10, 100]}', 50);
  const box = scene('cuboid: {size: [2, 2, 2]}', 1);
  await page.goto('/');
  await open(page, tower);
  await settled(page, draws);
  const first = await viewOf(page);
  await open(page, box);
  await settled(page, draws);
  expect(change(first, await viewOf(page))).toBeGreaterThan(50);
  await open(page, tower);
  await settled(page, draws);
  expect(change(first, await viewOf(page))).toBeLessThan(10);
});

// issue #85: the grid, in the same plane, showed through in stripes.
test('a ground at z = 0 hides the grid', async ({ page }) => {
  const draws = await countDraws(page);
  await page.goto('/');
  const square = '[[-100, -100], [-100, 100], [100, 100], [100, -100]]';
  await open(page, scene(`plane: {clip: [{operation: AND, vertices: ${square}}]}`));
  await settled(page, draws);
  // Colours of the ground in a band under the axes, across the middle of the view.
  const [darkest, lightest] = await page.evaluate<[number, number]>(`(() => {
    const view = document.querySelector('canvas');
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [view.width, view.height];
    const context = copy.getContext('2d');
    context.drawImage(view, 0, 0);
    const [w, h] = [view.width, view.height].map(Math.round);
    const { data } = context.getImageData(0.4 * w, 0.54 * h, 0.2 * w, 0.06 * h);
    const reds = data.filter((_, i) => i % 4 === 0);
    return [Math.min(...reds), Math.max(...reds)];
  })()`);
  expect(darkest).toBeGreaterThan(100); // the ground, not the background
  expect(lightest - darkest).toBeLessThan(5);
});

test('frees the materials of a deleted object', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { freed: number };
    w.freed = 0;
    const gl = WebGL2RenderingContext.prototype;
    const free = gl.deleteProgram;
    gl.deleteProgram = function (program) {
      w.freed++;
      free.call(this, program);
    };
  });
  const freed = () => page.evaluate(() => (window as unknown as { freed: number }).freed);
  const draws = await countDraws(page);
  await page.goto('/');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'one.yaml',
      mimeType: 'text/yaml',
      buffer: Buffer.from(
        '- sun: {dni: 1000}\n- entity:\n    name: box\n    primary: 0\n    geometry:\n' +
          '      - cuboid: {size: [1, 2, 3]}\n        material: {matte: {reflectivity: 1}}\n',
      ),
    });
  await page.locator('.sg-tree__label', { hasText: 'box' }).click();
  await settled(page, draws);
  const before = await freed();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  // The shader program goes with the last material that uses it.
  await expect.poll(freed).toBeGreaterThan(before);
});
