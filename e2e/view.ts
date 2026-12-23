import { expect, type Page } from '@playwright/test';

/** Counts the WebGL draw calls of the page. */
export async function countDraws(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const w = window as unknown as { draws: number };
    w.draws = 0;
    const gl = WebGL2RenderingContext.prototype;
    for (const name of ['drawArrays', 'drawElements'] as const) {
      const draw = gl[name] as (...args: number[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = function (
        this: WebGL2RenderingContext,
        ...args: number[]
      ) {
        w.draws++;
        draw.apply(this, args);
      };
    }
  });
  return () => page.evaluate(() => (window as unknown as { draws: number }).draws);
}

/** Waits until the view stops drawing; returns the number of draw calls. */
export async function settled(page: Page, draws: () => Promise<number>): Promise<number> {
  let before = -1;
  await expect
    .poll(
      async () => {
        const now = await draws();
        const still = now > 0 && now === before;
        before = now;
        return still;
      },
      { intervals: [500], timeout: 20_000 },
    )
    .toBe(true);
  return before;
}

/** The 3D view averaged over blocks of 16 × 16 pixels. */
const PIXELS = `(() => {
  const view = document.querySelector('canvas');
  const copy = document.createElement('canvas');
  [copy.width, copy.height] = [view.width, view.height];
  const context = copy.getContext('2d');
  context.drawImage(view, 0, 0);
  const { data } = context.getImageData(0, 0, copy.width, copy.height);
  const columns = Math.ceil(copy.width / 16);
  const sums = new Array(columns * Math.ceil(copy.height / 16)).fill(0);
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = [(i / 4) % copy.width, Math.floor(i / 4 / copy.width)];
    sums[Math.floor(y / 16) * columns + Math.floor(x / 16)] += data[i] / 256;
  }
  return sums;
})()`;
export const viewOf = (page: Page) => page.evaluate<number[]>(PIXELS);
/**
 * Largest change of a block between two views (0 to 255). The end of the
 * controls' damping still moves the lines by less than a pixel, which the
 * blocks hide; a new framing moves whole objects.
 */
export const change = (a: number[], b: number[]) =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? Infinity))));
