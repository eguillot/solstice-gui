import { expect, type Page } from '@playwright/test';

interface Counts {
  draws: number;
  /** Draws since the view was last cleared: those of the last image. */
  image: number;
}
const counts = (page: Page) =>
  page.evaluate(() => (window as unknown as { counts: Counts }).counts);

/**
 * Counts the WebGL draws of the page. A call for several ranges
 * (WEBGL_multi_draw) counts as many, as on the GPUs that take them one by one;
 * `multiDraw: false` hides that extension, as in a browser without it.
 */
export async function countDraws(
  page: Page,
  { multiDraw = true } = {},
): Promise<() => Promise<number>> {
  await page.addInitScript((multiDraw) => {
    const count: Counts = { draws: 0, image: 0 };
    (window as unknown as { counts: Counts }).counts = count;
    type Calls = Record<string, (...args: unknown[]) => unknown>;
    const before = (target: object, name: string, note: (args: unknown[]) => void) => {
      const call = (target as Calls)[name];
      if (!call) throw new Error(`no ${name}`);
      (target as Calls)[name] = function (this: unknown, ...args: unknown[]) {
        note(args);
        return call.apply(this, args);
      };
    };
    const add = (draws: number) => {
      count.draws += draws;
      count.image += draws;
    };
    const drawn = () => add(1);
    const gl = WebGL2RenderingContext.prototype;
    before(gl, 'drawArrays', drawn);
    before(gl, 'drawElements', drawn);
    before(gl, 'clear', () => {
      count.image = 0;
    });
    const extensions = new WeakSet<object>();
    const get = gl.getExtension as (name: string) => object | null;
    (gl as unknown as { getExtension: typeof get }).getExtension = function (
      this: WebGL2RenderingContext,
      name,
    ) {
      if (name !== 'WEBGL_multi_draw') return get.call(this, name);
      const extension = multiDraw ? get.call(this, name) : null;
      if (extension && !extensions.has(extension)) {
        extensions.add(extension);
        before(extension, 'multiDrawArraysWEBGL', (args) => add(args[5] as number));
        before(extension, 'multiDrawElementsWEBGL', (args) => add(args[6] as number));
      }
      return extension;
    };
  }, multiDraw);
  return async () => (await counts(page)).draws;
}

/** Draws of the last image (after `countDraws`). */
export const drawsPerImage = async (page: Page) => (await counts(page)).image;

/** Waits until the view stops drawing; returns the number of draws. */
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
