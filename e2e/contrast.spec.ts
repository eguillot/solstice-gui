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

/** Relative luminance of a pixel, as WCAG 2 defines it. */
const luminance = (rgb: readonly number[]) => {
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// Fewer triangles per mirror, hardly curved: the camera takes a hundred images to settle.
const file = readFileSync('examples/solar-tower.yaml', 'utf8').replaceAll(
  'slices: 32',
  'slices: 4',
);
const mirror = '{mirror: {reflectivity: *ref_mirror, slope_error: 2e-3}}';

for (const theme of ['dark', 'light'] as const)
  test(`mirrors stand out from the background, wherever they are seen from: ${theme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    test.slow(); // four images of a large field, without a graphics card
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
      await settled(page, draws);
      const taken = [await pixels(page)];
      // From the other side, with the mirrors turned by the sun.
      await page.getByLabel('azimuth', { exact: true }).fill('200');
      await page.getByLabel('elevation', { exact: true }).fill('40');
      const box = await page.locator('canvas').boundingBox();
      if (!box) throw new Error('no view');
      const [x, y] = [box.x + box.width / 2, box.y + box.height - 40];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + box.height / 2, y);
      await page.mouse.up();
      await settled(page, draws);
      taken.push(await pixels(page));
      return taken;
    };
    expect(file).toContain(mirror);
    const mirrors = await images(mirror);
    const width = await page.evaluate(() => document.querySelector('canvas')?.width ?? 0);
    const mattes = await images('{matte: {reflectivity: 1}}');

    mirrors.forEach((image, view) => {
      const other = mattes[view];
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
      expect(ratios[Math.floor(ratios.length / 50)], `view ${view}`).toBeGreaterThan(3);
    });
  });
