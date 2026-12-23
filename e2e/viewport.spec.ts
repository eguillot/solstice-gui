import { expect, test } from '@playwright/test';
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
// The scenes are opened as files, without their STL files: each STL that arrives can frame
// the scene again, from wherever the camera is in its animation, so the final angle would
// depend on the speed of the machine.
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
