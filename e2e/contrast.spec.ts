import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { countDraws, settled } from './view';

/** The pixels of the 3D view, RGBA. */
const pixels = (page: Page) =>
  page.evaluate<number[]>(`(() => {
    const view = document.querySelector('canvas');
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [view.width, view.height];
    const context = copy.getContext('2d');
    context.drawImage(view, 0, 0);
    return [...context.getImageData(0, 0, copy.width, copy.height).data];
  })()`);
/** The view's background in each theme (`src/scene/colors.ts`). */
const BACKGROUNDS = { dark: [0x1d, 0x20, 0x26], light: [0xec, 0xef, 0xf4] };
const THEMES = ['dark', 'light'] as const;

/** Relative luminance of a pixel, as WCAG 2 defines it. */
const luminance = (rgb: readonly number[]) => {
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// Fewer triangles per mirror, hardly curved: faster to draw.
const file = readFileSync('examples/solar-tower.yaml', 'utf8').replaceAll(
  'slices: 32',
  'slices: 4',
);
const mirror = '{mirror: {reflectivity: *ref_mirror, slope_error: 2e-3}}';

test('the mirrors of a field stand out from the background', async ({ page }) => {
  test.setTimeout(180_000); // images of a large field, without a graphics card
  await page.setViewportSize({ width: 1000, height: 600 });
  const draws = await countDraws(page);
  /** The same images of the field with `material` instead of its mirrors. */
  const images = async (material: string) => {
    await page.goto('/');
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'tower.yaml',
        mimeType: 'text/yaml',
        buffer: Buffer.from(file.replace(mirror, material)),
      });
    await page.locator('.sg-tree__label').first().waitFor();
    await page.getByLabel('Pivot rays').uncheck();
    const taken: { theme: (typeof THEMES)[number]; image: number[] }[] = [];
    const take = async () => {
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        await settled(page, draws);
        taken.push({ theme, image: await pixels(page) });
      }
    };
    await take();
    // The sun turns the mirrors. The camera stays: it takes a hundred images to
    // stop, too long here on a slow machine.
    await page.getByLabel('azimuth', { exact: true }).fill('200');
    await page.getByLabel('elevation', { exact: true }).fill('40');
    await take();
    return taken;
  };
  expect(file).toContain(mirror);
  const mirrors = await images(mirror);
  const width = await page.evaluate(() => document.querySelector('canvas')?.width ?? 0);
  const mattes = await images('{matte: {reflectivity: 1}}');

  mirrors.forEach(({ theme, image }, view) => {
    const other = mattes[view]?.image;
    if (!other) throw new Error('no image');
    // The pixels that change with the material are the mirrors'. Those at an
    // edge also show what is behind: keep the ones with four such neighbours.
    const isMirror = (i: number) =>
      [0, 1, 2].some((c) => Math.abs((image[i + c] ?? 0) - (other[i + c] ?? 0)) > 12);
    const ratios: number[] = [];
    for (let i = 0; i < image.length; i += 4) {
      if (![i, i - 4, i + 4, i - 4 * width, i + 4 * width].every(isMirror)) continue;
      ratios.push(contrast(luminance(image.slice(i, i + 3)), luminance(BACKGROUNDS[theme])));
    }
    ratios.sort((a, b) => a - b);
    expect(ratios.length, `mirror pixels in view ${view}`).toBeGreaterThan(1000);
    // 95 % of them: some lie on the gap between two mirrors, thinner than a pixel.
    expect(ratios[Math.floor(ratios.length / 20)], `view ${view}`).toBeGreaterThan(3);
  });
});

/** A heliostat that is a sphere, in each state (ADR 0010). */
const inState = (off: string, lines: string) => `- entity:
    name: ball
# solstice-gui: ${off}. Original:
#|    zx_pivot: {target: {position: [0, 90, 60]}}
${lines}# solstice-gui: end
    transform: {translation: [0, 0, 60]}
    children:
`;
const BALLS = {
  on: '- entity:\n    name: ball\n    transform: {translation: [0, 0, 60]}\n    children:\n',
  standby: inState('standby, at 0 50 60', '    zx_pivot: {target: {position: [0, 50, 60]}}\n'),
  disabled: inState('disabled, north', ''),
};

for (const [theme, state] of THEMES.flatMap((t) =>
  (['on', 'standby', 'disabled'] as const).map((s) => [t, s] as const),
))
  test(`a mirror stands out whichever way it faces, from any side: ${theme}, ${state}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    test.slow(); // the camera takes many images to stop
    await page.setViewportSize({ width: 1000, height: 600 });
    const draws = await countDraws(page);
    await page.goto('/');
    // A sphere has every orientation; above the grid, which would hide some.
    const sphere =
      `- sun: {dni: 1000}\n${BALLS[state]}` +
      '      - name: mirror\n        primary: 0\n        geometry:\n' +
      '          - sphere: {radius: 20, slices: 64}\n' +
      '            material: {mirror: {reflectivity: 1, slope_error: 0}}\n';
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'ball.yaml', mimeType: 'text/yaml', buffer: Buffer.from(sphere) });
    await page.locator('.sg-tree__label', { hasText: 'ball' }).waitFor();
    await expect(page.getByLabel('Heliostat states legend')).toHaveCount(state === 'on' ? 0 : 1);
    await settled(page, draws);
    await page.getByRole('combobox', { name: 'Navigation' }).selectOption('orbit');
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no view');
    // Turned from a corner: a drag that ends on the sphere selects it.
    const [x, y] = [box.x + 20, box.y + box.height - 20];
    // As loaded, then from another side. Not from below: the grid is in front.
    for (const turn of state === 'on' ? [0, 1 / 4] : [0]) {
      if (turn) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + turn * box.height, y); // the height: a whole turn
        await page.mouse.up();
        await settled(page, draws);
      }
      const image = await pixels(page);
      const [width, height] = await page.evaluate(() => {
        const view = document.querySelector('canvas');
        return [view?.width ?? 0, view?.height ?? 0];
      });
      let lowest = Infinity;
      // Well inside the sphere, which nearly fills the smaller side of the view.
      const reach = Math.floor(Math.min(width, height) * 0.33);
      for (let v = -reach; v <= reach; v += 4)
        for (let u = -reach; u <= reach; u += 4) {
          if (Math.hypot(u, v) > reach) continue;
          const i = 4 * ((Math.floor(height / 2) + v) * width + Math.floor(width / 2) + u);
          lowest = Math.min(
            lowest,
            contrast(luminance(image.slice(i, i + 3)), luminance(BACKGROUNDS[theme])),
          );
        }
      expect(lowest, `view turned by ${turn}`).toBeGreaterThan(3);
    }
  });
