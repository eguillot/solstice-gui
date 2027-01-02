import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isMap, isSeq, type YAMLMap } from 'yaml';
import { addEntity, duplicateEntity, removeEntity } from '../../src/edit/entities';
import { duplicateInField, removeFromField } from '../../src/edit/fieldItems';
import { Field, setHeliostats } from '../../src/edit/heliostats';
import { insertPair } from '../../src/edit/params';
import { applyPatches } from '../../src/edit/patch';
import { stateLabel, type OffState } from '../../src/edit/stateBlocks';
import { locate } from '../../src/model/locate';
import { buildOutline, type OutlineNode } from '../../src/model/outline';
import { buildSceneModel } from '../../src/model/scene';
import { loadYaml } from '../../src/yaml/load';

/** ADR 0010: an entity is duplicated or deleted with the states of its heliostats. */

const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');
const UP: OffState = { state: 'disabled', normal: [0, 0, 1] };
const SOUTH: OffState = { state: 'disabled', normal: [0, -1, 0] };
const AWAY: OffState = { state: 'standby', position: [50, 0, 95] };

/** The file once the heliostats `names` are in `state`. */
function put(text: string, state: OffState | null, ...names: string[]): string {
  const field = new Field(text);
  const ids = field.list.filter((h) => names.includes(h.name)).map((h) => h.id);
  const { patches, refused } = setHeliostats(field, ids, state);
  expect(refused).toEqual([]);
  return applyPatches(text, patches);
}
const idOf = (text: string, name: string) =>
  new Field(text).list.find((h) => h.name === name)?.id ?? '';
/** Index of the top-level item that declares `&anchor`. */
function entityIndex(text: string, anchor: string): number {
  const { contents } = loadYaml(text).doc;
  if (!isSeq(contents)) return -1;
  return contents.items.findIndex((i) => {
    const value = isMap(i) ? i.get('template', true) : undefined;
    return isMap(value) && value.anchor === anchor;
  });
}
const states = (text: string) =>
  Object.fromEntries(
    new Field(text).list.map((h) => [h.name, h.state ? stateLabel(h.state) : 'on']),
  );
const original = (text: string) => new Field(text).text;
const errors = (text: string) => {
  const { doc, diagnostics } = loadYaml(text);
  return [...diagnostics, ...buildSceneModel(doc).diagnostics].filter(
    (d) => d.severity === 'error',
  );
};
const NAMES = Object.keys(states(FIXTURE));
const LF_AND_CRLF = [
  ['LF', FIXTURE],
  ['CRLF', FIXTURE.replaceAll('\n', '\r\n')],
  ['no last line break', FIXTURE.replace(/\n# --- Not a heliostat[^]*$/, '').trimEnd()],
] as const;

describe.each(LF_AND_CRLF)('with heliostats off, %s', (_, file) => {
  // Two states, and a few on.
  const off = put(put(file, UP, ...NAMES.filter((_, i) => i % 3 === 0)), AWAY, 'line_2', 'own_1');

  it.each(NAMES)('deletes %s as if all were on, the others keep their state', (name) => {
    const before = loadYaml(file);
    const wanted = applyPatches(file, removeEntity(file, before.doc, idOf(file, name)));
    const after = applyPatches(off, removeFromField(new Field(off), idOf(off, name)));
    expect(original(after)).toBe(wanted);
    const others = new Map(Object.entries(states(off)));
    others.delete(name);
    // `field` is the heliostat itself once it holds only one.
    expect(Object.values(states(after))).toEqual([...others.values()]);
    expect(errors(after)).toEqual([]);
  });

  it.each(NAMES)('duplicates %s in its state', (name) => {
    const before = loadYaml(file);
    const wanted = applyPatches(file, duplicateEntity(file, before.doc, idOf(file, name)).patches);
    const copy = duplicateInField(new Field(off), off, idOf(off, name));
    const after = applyPatches(off, copy.patches);
    expect(original(after)).toBe(wanted);
    const field = new Field(after);
    const made = field.list.find((h) => h.id === field.currentId(copy.originalId));
    expect(made?.state).toEqual(new Field(off).list.find((h) => h.name === name)?.state);
    expect(field.list).toHaveLength(NAMES.length + 1);
    expect(errors(after)).toEqual([]);
  });
});

describe('deleting', () => {
  it('takes the copied template along with its last user only', () => {
    const off = put(FIXTURE, UP, 'line_1', 'line_2');
    const one = applyPatches(off, removeFromField(new Field(off), idOf(off, 'line_1')));
    expect(one).toContain('&unit_disabled');
    const none = applyPatches(one, removeFromField(new Field(one), idOf(one, 'line_2')));
    expect(none).not.toContain('unit_disabled');
    expect(none).not.toContain('solstice-gui:');
  });

  it('takes the heliostats of a group', () => {
    const off = put(FIXTURE, UP, 'field.inline_1', 'field.inline_2');
    const group = idOf(off, 'field.inline_1').replace(/\/children.*/, '');
    const after = applyPatches(off, removeFromField(new Field(off), group));
    expect(after).not.toContain('solstice-gui:');
    expect(after).not.toContain('inline_1');
  });

  it('leaves the template that an off heliostat uses, and its copy', () => {
    const off = put(FIXTURE, UP, 'line_1');
    const field = new Field(off);
    expect(() => removeFromField(field, '4/template')).toThrow('*unit');
    expect(() => removeFromField(field, '5/template')).toThrow('written for heliostats');
    expect(() => duplicateInField(field, off, '5/template')).toThrow('written for heliostats');
  });
});

describe('what is added after a heliostat that is off', () => {
  it('goes after its block: an entity of the same list', () => {
    const off = put(FIXTURE.replace(/\n# --- Not a heliostat[^]*$/, '\n'), UP, 'nested_1');
    const field = new Field(off);
    const id = idOf(off, 'nested_1');
    const after = applyPatches(off, addEntity(off, loadYaml(off).doc, id).patches);
    expect(after).toContain(
      '    - *post_disabled\n# solstice-gui: end\n    - name: entity_1\n- entity:\n    name: nested_2',
    );
    expect(states(put(after, null, 'nested_1'))['nested_1']).toBe('on');
    expect(field.text).toBe(original(off));
  });

  it('goes after its block: an entity at the end of the file', () => {
    const line = `- sun: &sun {dni: 1}
- template: &unit {name: p, zx_pivot: {target: {position: [0, 0, 9]}}}
- entity: {name: a, children: [*unit]}
- entity: {name: b, children: [*unit]}`;
    for (const text of [line, `${line}\n`]) {
      const off = put(text, UP, 'b');
      const after = applyPatches(off, addEntity(off, loadYaml(off).doc).patches);
      expect(after).toMatch(/# solstice-gui: end\n- entity:\n {4}name: entity_1\n?$/);
      expect(states(after)).toEqual({ a: 'on', b: 'disabled, up' });
    }
  });

  it('goes after its block: a key', () => {
    const text = `- sun: &sun {dni: 1}
- entity:
    name: a
    zx_pivot: {target: {position: [0, 0, 9]}}
`;
    const off = put(text, UP, 'a');
    const map = locate(loadYaml(off).doc, '1/entity')?.node;
    expect(isMap(map)).toBe(true);
    const after = applyPatches(off, [insertPair(off, map as YAMLMap, 'primary', '0')]);
    expect(after).toContain('# solstice-gui: end\n    primary: 0\n');
    expect(put(after, null, 'a')).toBe(`${text}    primary: 0\n`);
  });

  it('stays in the block that holds the whole item', () => {
    const off = put(FIXTURE, UP, 'line_1');
    const map = locate(loadYaml(off).doc, '5/template')?.node;
    const added = insertPair(off, map as YAMLMap, 'primary', '0');
    const after = applyPatches(off, [added]);
    expect(after).toMatch(/\n {4}primary: 0\n# solstice-gui: end\n/);
  });
});

describe('a template whose uses come and go while heliostats are off', () => {
  /** `own_1` and its copy, which share the lines of `&own_t` where the state is written. */
  const twins = () => {
    const off = put(FIXTURE, SOUTH, 'own_1');
    return applyPatches(off, duplicateInField(new Field(off), off, idOf(off, 'own_1')).patches);
  };

  it.each(['own_1', 'own_2'])('turns on %s alone, the other keeps its state', (name) => {
    const text = twins();
    expect(states(text)).toMatchObject({ own_1: 'disabled, south', own_2: 'disabled, south' });
    const after = put(text, null, name);
    expect(states(after)).toMatchObject({
      own_1: 'disabled, south',
      own_2: 'disabled, south',
      [name]: 'on',
    });
    expect(original(after)).toBe(original(text));
    expect(errors(after)).toEqual([]);
    const on = put(after, null, 'own_1', 'own_2');
    expect(on).toBe(original(text));
  });

  it('puts one in another state, and both on', () => {
    const text = twins();
    const mixed = put(text, AWAY, 'own_2');
    expect(states(mixed)).toMatchObject({ own_1: 'disabled, south', own_2: 'standby, at 50 0 95' });
    expect(put(mixed, null, 'own_1', 'own_2')).toBe(original(text));
    expect(put(text, null, 'own_1', 'own_2')).toBe(original(text));
  });

  it('still asks before losing an edit of the lines they share', () => {
    const text = twins().replace(
      /(transform: \{)(rotation|translation)([^\n]*\n# solstice-gui: end)/,
      '$1 $2$3',
    );
    const field = new Field(text);
    const { refused } = setHeliostats(field, [idOf(text, 'own_2')], null);
    expect(refused.map((r) => r.name)).toEqual(['own_2']);
    expect(refused[0]?.edited).toBeDefined();
  });

  it('turns on, or to another state, the last user of a template', () => {
    const off = put(FIXTURE, UP, 'line_1', 'line_2', 'line_3');
    const two = applyPatches(off, removeFromField(new Field(off), idOf(off, 'line_1')));
    const last = applyPatches(two, removeFromField(new Field(two), idOf(two, 'line_3')));
    expect(put(last, null, 'line_2')).toBe(original(last));
    const away = put(last, AWAY, 'line_2');
    expect(away).not.toContain('unit_');
    expect(states(away)['line_2']).toBe('standby, at 50 0 95');
    expect(put(away, null, 'line_2')).toBe(original(last));
  });

  it('puts back the lines of heliostats whose pivot is deleted from their template', () => {
    const off = put(FIXTURE, UP, 'nested_1', 'nested_2', 'line_1');
    const field = new Field(off);
    const post = field.found.find((f) => f.name === 'nested_1')?.hops[1]?.region.index ?? -1;
    const head = field.currentId(`${post}/template/children/0`);
    const after = applyPatches(off, removeFromField(field, head));
    expect(after).not.toMatch(/(post|head)_disabled/);
    expect(states(after)['line_1']).toBe('disabled, up');
    expect(original(after)).toBe(
      applyPatches(
        FIXTURE,
        removeEntity(FIXTURE, loadYaml(FIXTURE).doc, `${post}/template/children/0`),
      ),
    );
  });
});

describe('every entity of a file, duplicated and deleted with all its heliostats off', () => {
  const files = [
    'tests/fixtures/heliostats.yaml',
    'tests/fixtures/man-solar-furnace.yaml',
    'examples/heliostat-field.yaml',
  ];
  const attempt = (edit: () => string) => {
    try {
      return edit();
    } catch {
      return undefined;
    }
  };
  /** Ids of the entities and templates, those inside templates and instances included. */
  const entities = (nodes: readonly OutlineNode[]): string[] =>
    nodes.flatMap((n) => [
      ...(/\/(entity|template|children\/\d+)$/.test(n.id) ? [n.id] : []),
      ...entities(n.children),
    ]);

  it.each(files.flatMap((f) => [[f, SOUTH] as const, [f, AWAY] as const]))(
    '%s, %o',
    (name, state) => {
      const text = readFileSync(name, 'utf8');
      const { doc } = loadYaml(text);
      const off = put(text, state, ...new Field(text).list.map((h) => h.name));
      const field = new Field(off);
      expect(field.copies.length).toBeGreaterThan(0);
      let done = 0;
      for (const id of entities(buildOutline(doc))) {
        const now = field.currentId(id);
        const pairs = [
          [
            attempt(() => applyPatches(text, removeEntity(text, doc, id))),
            attempt(() => applyPatches(off, removeFromField(field, now))),
          ],
          [
            attempt(() => applyPatches(text, duplicateEntity(text, doc, id).patches)),
            attempt(() => applyPatches(off, duplicateInField(field, off, now).patches)),
          ],
        ];
        for (const [i, [wanted, after]] of pairs.entries()) {
          const what = `${i === 0 ? 'delete' : 'duplicate'} ${id}`;
          if (after === undefined) continue; // refused
          done++;
          const next = new Field(after);
          expect(next.text, what).toBe(wanted);
          // Nothing breaks that does not break with the heliostats on.
          expect(errors(after).length, what).toBeLessThanOrEqual(errors(wanted ?? '').length);
          // Each copy is still right after its template, with nothing in between.
          for (const c of next.copies) expect(c.block.at, what).toBe(next.copyPlace(c.index));
        }
      }
      expect(done).toBeGreaterThan(15);
    },
  );
});

describe('the children of a template whose heliostats are off', () => {
  const text = readFileSync('examples/heliostat-field.yaml', 'utf8');
  const names = new Field(text).list.map((h) => h.name);
  const off = put(text, UP, ...names);
  const field = new Field(off);
  const template = entityIndex(text, 'heliostat');
  const child = field.currentId(`${template}/template/children/0`);

  it('the only one is deleted, and the copy that the heliostats use stays', () => {
    const after = applyPatches(off, removeFromField(field, child));
    expect(after).toContain('&heliostat_disabled');
    expect(errors(after)).toEqual([]);
    expect(Object.values(states(after))).toEqual(names.map(() => 'disabled, up'));
  });

  it('the last one is duplicated in the template, not in its copy', () => {
    const after = applyPatches(off, duplicateInField(field, off, child).patches);
    const { doc } = loadYaml(after);
    const count = (i: number) => {
      const list = locate(doc, `${i}/template/children`)?.node;
      return isSeq(list) ? list.items.length : 0;
    };
    expect([count(template), count(template + 1)]).toEqual([2, 1]);
  });
});
