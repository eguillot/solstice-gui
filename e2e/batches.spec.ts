import { expect, test, type Page } from '@playwright/test';
import { countDraws, drawsPerImage, settled } from './view';

// Issue #92, step 2: opaque objects are drawn together (ADR 0009).

/** Average colour of a square of 9 × 9 pixels at the centre of the 3D view. */
const centre = (page: Page) =>
  page.evaluate<[number, number, number]>(`(() => {
    const view = document.querySelector('canvas');
    const copy = document.createElement('canvas');
    copy.width = copy.height = 9;
    const context = copy.getContext('2d');
    context.drawImage(view, view.width / 2 - 4, view.height / 2 - 4, 9, 9, 0, 0, 9, 9);
    const { data } = context.getImageData(0, 0, 9, 9);
    return [0, 1, 2].map((c) => data.filter((_, i) => i % 4 === c).reduce((a, b) => a + b, 0) / 81);
  })()`);
const distance = (a: number[], b: number[]) =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? Infinity))));

/** A square of 20 × 20 at the origin; `turn` in degrees about X. */
const square = (turn: number) => `- sun: {dni: 1000}
- material: &two_sides
    front: {matte: {reflectivity: 0}}
    back: {mirror: {reflectivity: 1, slope_error: 0}}
- entity:
    name: sheet
    primary: 0
    transform: {translation: [0, 0, 0], rotation: [${turn}, 0, 0]}
    geometry:
      - material: *two_sides
        plane: {clip: [{operation: AND, vertices: [[-10, -10], [-10, 10], [10, 10], [10, -10]]}]}
`;
const open = async (page: Page, text: string) => {
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'scene.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) });
  await page.locator('.sg-tree__label', { hasText: 'sheet' }).waitFor();
};

for (const [example, multiDraw] of [
  ['solar-tower', true],
  ['solar-tower', false],
  ['odeillo', true],
] as const) {
  test(`draws ${example} in a few draws ${multiDraw ? 'with' : 'without'} multi-draw`, async ({
    page,
  }) => {
    const draws = await countDraws(page, { multiDraw });
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Load example' }).selectOption(example);
    await expect(page.locator('.sg-tree__label').first()).toBeVisible({ timeout: 20_000 });
    await settled(page, draws);
    // One draw per object was 393 and 20 680. Grid, axes, arrow and rays included.
    expect(await drawsPerImage(page)).toBeLessThan(30);
  });
}

for (const multiDraw of [true, false]) {
  test(`shows the sides and the selection ${multiDraw ? 'with' : 'without'} multi-draw`, async ({
    page,
  }) => {
    const draws = await countDraws(page, { multiDraw });
    await page.goto('/');
    const tint = page.getByLabel('Tint back faces');

    // The front of a plane looks toward +Z, and the camera is above: no tint.
    await open(page, square(0));
    await settled(page, draws);
    const front = await centre(page);
    await tint.check();
    await settled(page, draws);
    expect(distance(front, await centre(page))).toBeLessThan(2);

    // Turned over: another material, and tinted.
    await open(page, square(180));
    await settled(page, draws);
    const tinted = await centre(page);
    await tint.uncheck();
    await settled(page, draws);
    const back = await centre(page);
    expect(distance(front, back)).toBeGreaterThan(20);
    expect(distance(tinted, back)).toBeGreaterThan(20);

    // A click selects the object, which glows; a click beside it clears both.
    const canvas = page.locator('canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no view');
    const { width, height } = box;
    await canvas.click({ position: { x: width / 2, y: height / 2 } });
    await expect(page.locator('.sg-tree__label--selected')).toHaveCount(1);
    await settled(page, draws);
    const [red, , blue] = await centre(page);
    expect(red - blue).toBeGreaterThan(back[0] - back[2] + 40);
    await canvas.click({ position: { x: width / 2, y: height - 10 } });
    await expect(page.locator('.sg-tree__label--selected')).toHaveCount(0);
    await settled(page, draws);
    expect(distance(back, await centre(page))).toBeLessThan(2);
  });
}

// Opaque objects are drawn in a batch, the others alone: two click handlers.
for (const [kind, text] of [
  ['opaque', square(0)],
  ['transparent', square(0).replace('{matte: {reflectivity: 0}}', '{virtual: }')],
] as const) {
  test(`turning the view does not change the selection: ${kind}`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    const draws = await countDraws(page);
    await page.goto('/');
    await open(page, text);
    await settled(page, draws);
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no view');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const selected = page.locator('.sg-tree__label--selected');
    const drag = async (by: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + by, y, { steps: 4 });
      await page.mouse.up();
    };
    // Pressed and released on the object.
    await drag(40);
    await settled(page, draws);
    await expect(selected).toHaveCount(0);
    // A click that shakes still selects.
    await drag(3);
    await expect(selected).toHaveCount(1);
  });
}

// The buffers already on the graphics card are changed in part: only the pixels tell.
test('an edit of one object shows, and its undo', async ({ page }) => {
  const box = (name: string, size: string, x: number, y: number) =>
    `- entity: {name: ${name}, primary: 0, transform: {translation: [${x}, ${y}, 2]}, ` +
    `geometry: [{material: *dark, cuboid: {size: ${size}}}]}\n`;
  const text =
    square(180) + // its mirror side up; larger than the others, it sets the framing
    '- material: &dark {matte: {reflectivity: 0}}\n' +
    box('first', '[1, 1, 1]', -8, 8) +
    box('middle', '[0.1, 0.1, 0.1]', 8, -8) +
    box('last', '[1, 1, 1]', 8, 8);
  const draws = await countDraws(page);
  await page.goto('/');
  await open(page, text);
  await settled(page, draws);
  const before = await centre(page);

  const label = (name: string) => page.locator('.sg-tree__label', { hasText: name });
  await label('middle').click();
  // On the name: the middle of the line may be the tag of the alias.
  await label('cuboid')
    .nth(1)
    .click({ position: { x: 25, y: 8 } });
  const field = (name: string) => page.locator('.sg-panel--right').getByRole('textbox', { name });
  for (const axis of ['x', 'y']) await field(`size ${axis}`).fill('5');
  await label('middle').click();
  await settled(page, draws);
  expect(distance(before, await centre(page))).toBeLessThan(2); // not there yet

  await field('translation x').fill('0');
  await field('translation y').fill('0');
  await label('first').click();
  await settled(page, draws);
  expect(distance(before, await centre(page))).toBeGreaterThan(20);

  const undo = page.getByRole('button', { name: 'Undo' });
  while (await undo.isEnabled()) await undo.click();
  await settled(page, draws);
  expect(distance(before, await centre(page))).toBeLessThan(2);
});
