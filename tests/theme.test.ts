import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCENE_COLORS } from '../src/scene/colors';

const css = readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');

/** The `--sg-*` colours a rule declares, by name. */
const palette = (selector: string) => {
  const start = css.indexOf(`:where(${selector}) {`);
  if (start < 0) throw new Error(`no ${selector}`);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--sg-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
  ) as Record<string, string>;
};
const PALETTES = {
  dark: palette('.solstice-gui'),
  light: palette(".solstice-gui[data-sg-theme='light']"),
};

/** Contrast of two colours, as WCAG 2 defines it. */
function contrast(a = '', b = ''): number {
  const [x = 0, y = 0] = [a, b]
    .map((hex) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe.each(['dark', 'light'] as const)('the %s theme', (theme) => {
  const colors = PALETTES[theme];

  it('gives text a contrast of at least 4.5 to 1 on every background', () => {
    for (const text of ['text', 'muted', 'accent', 'error', 'warning', 'info'])
      for (const back of ['bg', 'panel', 'control', 'highlight', 'tag', 'tag-alias'])
        expect(contrast(colors[text], colors[back]), `${text} on ${back}`).toBeGreaterThanOrEqual(
          4.5,
        );
  });

  it('shows the lines and markers of the 3D view on its background, at 3 to 1', () => {
    const { background, rays, anchor, selected, axes = [] } = SCENE_COLORS[theme];
    for (const line of [...Object.values(rays), anchor, selected, ...axes])
      expect(contrast(line, background), line).toBeGreaterThanOrEqual(3);
  });
});

it('gives the day theme every colour of the night one', () => {
  expect(Object.keys(PALETTES.light).sort()).toEqual(Object.keys(PALETTES.dark).sort());
});
