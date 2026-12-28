import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ADR 0006, rule 5: the editor's stylesheet never styles the host page and
// uses only sg- classes, so a host's own classes (.panel, .muted…) cannot
// clash with it.

const css = readFileSync(new URL('../src/ui/app.css', import.meta.url), 'utf8');

/** Every selector of the stylesheet (comments and at-rule headers dropped). */
function selectors(text: string): string[] {
  const noComments = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes sg-[\w-]+ \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  const out: string[] = [];
  for (const m of noComments.matchAll(/([^{}]+)\{/g)) {
    const prelude = (m[1] ?? '').trim();
    if (prelude.startsWith('@')) continue;
    out.push(...prelude.split(',').map((s) => s.trim()));
  }
  return out;
}

describe('app.css scope', () => {
  const all = selectors(css);

  it('finds the selectors', () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it('scopes every selector to .solstice-gui or an sg- class', () => {
    const outside = all.filter((s) => !/^(:where\()?\.(solstice-gui|sg-)/.test(s));
    expect(outside).toEqual([]);
  });

  it('uses no class without the sg- prefix', () => {
    const classes = all.flatMap((s) => [...s.matchAll(/\.([\w-]+)/g)].map((m) => m[1]));
    expect(classes.filter((c) => c !== 'solstice-gui' && !c?.startsWith('sg-'))).toEqual([]);
  });

  it('declares the theme as --sg- custom properties only', () => {
    const props = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    expect(props.length).toBeGreaterThan(0);
    expect(props.filter((p) => !p?.startsWith('--sg-'))).toEqual([]);
  });
});

describe('theme defaults', () => {
  it('are declared with zero specificity, so a host rule on .solstice-gui wins', () => {
    const block = /:where\(\.solstice-gui\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(block).toContain('--sg-accent');
    const plain = /(?:^|\})\s*\.solstice-gui\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(plain).toContain('color-scheme');
    expect(plain).not.toMatch(/--sg-[\w-]+\s*:/);
  });
});

describe('font sizes', () => {
  it('are relative (rem/em), so the whole editor follows the host root size', () => {
    const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((s) => !/^[\d.]+r?em$/.test(s ?? ''))).toEqual([]);
  });
});
