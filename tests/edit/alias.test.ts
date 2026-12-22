import { basename, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isAlias,
  isCollection,
  isPair,
  parseDocument,
  visit,
  type Alias,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { duplicateAlias } from '../../src/edit/alias';
import { applyPatch } from '../../src/edit/patch';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { FIXTURES, LARGE_SCENE_TIMEOUT, maxCases, yamlFiles } from '../helpers';

/** Every alias of a document with the collection holding it, in document order. */
function aliases(text: string) {
  const doc = parseDocument(text, PARSE_OPTIONS);
  const out: { alias: Alias; parent: YAMLMap | YAMLSeq }[] = [];
  visit(doc, {
    Alias(_, node, path) {
      const up = path[path.length - 1];
      const parent = isPair(up) ? path[path.length - 2] : up;
      if (isAlias(node) && isCollection(parent)) out.push({ alias: node, parent });
    },
  });
  return { doc, out };
}

function copyNth(text: string, n = 0): string {
  const { doc, out } = aliases(text);
  const a = out[n];
  if (!a) throw new Error(`no alias #${n}`);
  return applyPatch(text, duplicateAlias(text, doc, a.alias, a.parent));
}

const js = (text: string) => parseDocument(text, PARSE_OPTIONS).toJS({ maxAliasCount: -1 });

describe('duplicateAlias', () => {
  it('copies a block sequence under its key, re-indented, without anchors', () => {
    const text = `- geometry: &g
    - cuboid: &c { size: [1, 1, 1] }
      material: &m
        virtual:
- entity:
    name: a
    geometry: *g   # shared
- material: *m
`;
    const out = copyNth(text);
    expect(out).toBe(`- geometry: &g
    - cuboid: &c { size: [1, 1, 1] }
      material: &m
        virtual:
- entity:
    name: a
    geometry:
      - cuboid: { size: [1, 1, 1] }
        material:
          virtual:   # shared
- material: *m
`);
    // `*m` after the copy still names the original material.
    expect(js(out)).toEqual(js(text));
  });

  it('copies a block mapping in place of a sequence item', () => {
    const text = `- template: &t
    name: t
    transform: { rotation: [0, 0, 90] }
- entity:
    name: a
    children:
      - *t
`;
    expect(copyNth(text)).toBe(`- template: &t
    name: t
    transform: { rotation: [0, 0, 90] }
- entity:
    name: a
    children:
      - name: t
        transform: { rotation: [0, 0, 90] }
`);
  });

  it('copies flow nodes in place, also inside flow collections', () => {
    const text = '- a: &s [1, 2, &k 3]\n- b: { x: *s, y: [*s] }\n- c: *k\n';
    const once = copyNth(text, 0);
    expect(once).toBe('- a: &s [1, 2, &k 3]\n- b: { x: [1, 2, 3], y: [*s] }\n- c: *k\n');
    expect(js(once)).toEqual(js(text));
  });

  it('keeps CRLF line endings', () => {
    const text =
      '- geometry: &g\r\n    - plane: {}\r\n- entity: { name: a }\r\n- x:\r\n    g: *g\r\n';
    expect(copyNth(text)).toBe(
      '- geometry: &g\r\n    - plane: {}\r\n- entity: { name: a }\r\n- x:\r\n    g:\r\n      - plane: {}\r\n',
    );
  });

  it('rewrites the flow sequence holding the alias in block style', () => {
    const text = `- template: &t
    name: t
    transform: {translation: [0, 0, 3]}
- entity:
    name: H1
    children: [*t, *t]
`;
    expect(copyNth(text, 0)).toBe(`- template: &t
    name: t
    transform: {translation: [0, 0, 3]}
- entity:
    name: H1
    children:
      - name: t
        transform: {translation: [0, 0, 3]}
      - *t
`);
  });

  it('rewrites a flow mapping holding the alias in block style', () => {
    const text =
      '- geometry: &g\n    - cuboid: { size: [1, 1, 1] }\n- entity: {name: a, primary: 0, geometry: *g, x: }\n';
    const out = copyNth(text);
    expect(out).toBe(
      '- geometry: &g\n    - cuboid: { size: [1, 1, 1] }\n- entity:\n    name: a\n    primary: 0\n    geometry:\n      - cuboid: { size: [1, 1, 1] }\n    x:\n',
    );
    expect(js(out)).toEqual(js(text));
  });

  it('refuses a block copy in nested flow collections or among comments', () => {
    for (const text of [
      '- a: &m\n    k: 1\n- b: {c: [*m]}\n',
      '- a: &m\n    k: 1\n- b: [ # note\n    *m]\n',
    ]) {
      const { doc, out } = aliases(text);
      const a = out[0];
      if (!a) throw new Error('no alias');
      expect(() => duplicateAlias(text, doc, a.alias, a.parent)).toThrow(/flow collection/);
    }
  });

  it('refuses a copy whose inner alias would name a redefined anchor (review #22)', () => {
    const text = readFileSync(join(FIXTURES, 'redefined-anchor.yaml'), 'utf8');
    const { doc, out } = aliases(text);
    const x = out.find((a) => a.alias.source === 'x');
    if (!x) throw new Error('no *x');
    expect(() => duplicateAlias(text, doc, x.alias, x.parent)).toThrow(/\*m .*redefined/);
  });

  it('copies when the inner aliases still name the same nodes', () => {
    const text = '- m: &m 1\n- t: &t {a: *m}\n- u: *t\n- m2: &m 2\n';
    expect(copyNth(text, 1)).toBe('- m: &m 1\n- t: &t {a: *m}\n- u: {a: *m}\n- m2: &m 2\n');
  });

  // Property: on every fixture and example, copying any alias keeps the data
  // and the text valid.
  for (const file of yamlFiles()) {
    const text = readFileSync(file, 'utf8');
    const count = aliases(text).out.length;
    if (count === 0 || parseDocument(text, PARSE_OPTIONS).errors.length > 0) continue;
    // Spread evenly when they are not all tried.
    const every = Math.ceil(count / Math.min(count, maxCases(text)));
    const picked = [...Array(count).keys()].filter((n) => n % every === 0);
    it(
      `keeps the data of ${basename(file)} for ${picked.length} of its ${count} aliases`,
      () => {
        const before = js(text);
        for (const n of picked) {
          const { doc, out } = aliases(text);
          const a = out[n];
          if (!a) continue;
          let after: string;
          try {
            after = applyPatch(text, duplicateAlias(text, doc, a.alias, a.parent));
          } catch (e) {
            expect(String(e)).toMatch(/flow collection|redefined/);
            continue;
          }
          const parsed = parseDocument(after, PARSE_OPTIONS);
          expect(parsed.errors, `alias #${n} *${a.alias.source}`).toEqual([]);
          expect(parsed.toJS({ maxAliasCount: -1 }), `alias #${n}`).toEqual(before);
        }
      },
      LARGE_SCENE_TIMEOUT,
    );
  }
});
