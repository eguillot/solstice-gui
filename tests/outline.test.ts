import { describe, expect, it } from 'vitest';
import { buildOutline, findNode, type OutlineNode } from '../src/model/outline';
import { loadYaml } from '../src/yaml/load';
import { readExample, readFixture } from './helpers';

function outlineOf(
  name: string,
  read: (name: string) => string = readFixture,
): { text: string; outline: OutlineNode[] } {
  const { text, doc } = loadYaml(read(name));
  return { text, outline: buildOutline(doc) };
}

/** Compact `kind:label` tree for snapshot-like assertions. */
function shape(nodes: readonly OutlineNode[]): unknown[] {
  return nodes.map((n) =>
    n.children.length ? { [`${n.kind}:${n.label}`]: shape(n.children) } : `${n.kind}:${n.label}`,
  );
}

describe('buildOutline — heliostat example', () => {
  const { text, outline } = outlineOf('heliostat-field.yaml', readExample);

  it('lists top-level items in document order', () => {
    expect(outline.map((n) => `${n.kind}:${n.label}`)).toEqual([
      'sun:sun',
      'material:mirror',
      'material:concrete',
      'geometry:facet',
      'entity:tower',
      'template:heliostat',
      'entity:H1',
      'entity:H2',
      'entity:control_room',
    ]);
  });

  // AUD-05: name, else anchor, else kind; what the node is goes to the detail.
  it('labels nodes by name or anchor, with the kind as a detail', () => {
    expect(outline.slice(1, 6).map((n) => n.detail)).toEqual([
      'material, front: mirror / back: matte',
      'material, matte',
      'geometry, 1 object',
      undefined,
      'template pivot, zx_pivot',
    ]);
    const tower = outline[4]!.children[0]!;
    expect([tower.label, tower.detail]).toEqual(['geometry', '1 object']);
    // The sun is unique: its anchor (`&sun`) stays a tag.
    expect(outline[0]!.label).toBe('sun');
  });

  // AUD-08
  it('links what is reached through an alias to its definition', () => {
    const at = (id: string) => findNode(outline, id)!;
    expect(at('6/entity/children/0').definition).toBe('5/template');
    expect(at('6/entity/children/0/children/0/geometry').definition).toBe('3/geometry');
    expect(at('3/geometry/0').material).toEqual({ alias: 'mirror', definition: '1/material' });
    expect(at('5/template').definition).toBeUndefined();
  });

  it('builds the entity hierarchy with geometry, pivots and anchors', () => {
    const tower = outline[4];
    expect(shape([tower!])).toEqual([
      {
        'entity:tower': [
          { 'geometry:geometry': ['object:cylinder'] },
          {
            'entity:receiver': [{ 'geometry:geometry': ['object:plane'] }, 'anchor:aim'],
          },
        ],
      },
    ]);
  });

  it('expands template instances reached through aliases', () => {
    const h1 = findNode(outline, '6/entity')!;
    const pivot = h1.children[0]!;
    expect(pivot.label).toBe('pivot');
    expect(pivot.viaAlias).toBe('heliostat');
    expect(pivot.id).toBe('6/entity/children/0');
    expect(pivot.detail).toBe('zx_pivot');
    const pivotNode = pivot.children.find((c) => c.kind === 'pivot')!;
    expect(pivotNode.detail).toBe('target anchor: tower.receiver.aim');
    const reflector = pivot.children.find((c) => c.kind === 'entity')!;
    expect(reflector.label).toBe('reflector');
    expect(reflector.detail).toBe('primary');
    const geometry = reflector.children[0]!;
    expect(geometry.viaAlias).toBe('facet');
    expect(geometry.children[0]!.label).toBe('plane');
    expect(geometry.label).toBe('facet');
    expect(geometry.children[0]!.material?.alias).toBe('mirror');
    expect(geometry.children[0]!.detail).toBe('front: mirror / back: matte');
  });

  it('gives each template usage its own id but the same source range', () => {
    const a = findNode(outline, '6/entity/children/0')!;
    const b = findNode(outline, '7/entity/children/0')!;
    expect(a.id).not.toBe(b.id);
    expect(a.range).toEqual(b.range);
  });

  it('reports anchors with their usage count', () => {
    expect(outline[5]!.anchor).toEqual({ name: 'heliostat', usages: 2 });
    expect(outline[3]!.anchor).toEqual({ name: 'facet', usages: 1 });
  });

  it('summarises the sun', () => {
    expect(outline[0]!.detail).toBe('dni 1000, pillbox');
  });

  it('keeps source ranges that point at the right text', () => {
    const tower = outline[4]!;
    expect(text.slice(tower.range![0], tower.range![1])).toMatch(/^entity:\n {4}name: tower/);
    const aim = findNode(outline, '4/entity/children/0/anchors/0')!;
    expect(text.slice(aim.range![0], aim.range![1])).toBe('{name: aim, position: [0, 0, 0]}');
  });
});

describe('buildOutline — other fixtures', () => {
  it('handles the man page solar furnace (9 template instances)', () => {
    const { outline } = outlineOf('man-solar-furnace.yaml');
    const instances = outline.filter((n) => n.kind === 'entity' && /^H\d$/.test(n.label));
    expect(instances).toHaveLength(9);
    for (const h of instances) expect(h.children[0]?.viaAlias).toBe('H');
    expect(outline.find((n) => n.kind === 'template')?.anchor).toEqual({ name: 'H', usages: 9 });
  });

  it('still builds a tree for a spec-invalid scene', () => {
    const { outline } = outlineOf('invalid-spec.yaml');
    expect(outline.map((n) => n.label)).toEqual(['m', 'bad.name', 'group', 'self']);
    expect(shape([findNode(outline, '2/entity')!])).toEqual([
      { 'entity:group': ['pivot:x_pivot', { 'entity:inner': ['pivot:zx_pivot'] }] },
    ]);
  });

  it('does not throw on a syntactically broken file', () => {
    expect(() => outlineOf('invalid-syntax.yaml')).not.toThrow();
  });

  it('flags a sun without dni instead of printing undefined', () => {
    const outline = buildOutline(loadYaml('- sun: {pillbox: {half_angle: 0.2}}\n').doc);
    expect(outline[0]!.detail).toBe('dni missing, pillbox');
  });

  it('marks unknown top-level items', () => {
    const outline = buildOutline(loadYaml('- sun: {dni: 1}\n- foo: 1\n- {a: 1, b: 2}\n').doc);
    expect(outline.map((n) => n.kind)).toEqual(['sun', 'unknown', 'unknown']);
  });

  it('survives a self-referencing alias', () => {
    const text = '- template: &t\n    name: a\n    children: [*t]\n';
    expect(() => buildOutline(loadYaml(text).doc)).not.toThrow();
  });
});
