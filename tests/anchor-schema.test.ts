import { isMap, type YAMLMap } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildOutline, type OutlineNode } from '../src/model/outline';
import { buildSceneModel, type SceneEntity } from '../src/model/scene';
import { identifierError, readAnchors } from '../src/schema/anchor';
import { getValue } from '../src/yaml/nodes';
import { loadYaml } from '../src/yaml/load';
import { readFixture } from './helpers';

// spec: solstice-format.md#anchors — rules of parse_anchor / parse_anchors /
// anchor_register_name / parse_identifier_string (solparser_entity.c)

function read(flow: string) {
  const { doc } = loadYaml(`{anchors: ${flow}}`);
  if (!isMap(doc.contents)) throw new Error('fixture must be a mapping');
  return readAnchors(doc, getValue(doc.contents as YAMLMap, 'anchors'), 'entity e');
}
const errors = (r: ReturnType<typeof read>) =>
  r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);

describe('readAnchors', () => {
  it('reads `position` in the entity frame', () => {
    const r = read('[{name: a, position: [1, 2, 3]}]');
    expect(r.diagnostics).toEqual([]);
    expect(r.anchors).toEqual([{ index: 0, name: 'a', position: [1, 2, 3] }]);
  });
  it('puts a `hyperboloid_image_focals` anchor at (0, 0, image); `real` must still be > 0', () => {
    const r = read('[{name: f, hyperboloid_image_focals: {real: 3, image: 7}}]');
    expect(r.diagnostics).toEqual([]);
    expect(r.anchors[0]!.position).toEqual([0, 0, 7]);
    expect(errors(read('[{name: f, hyperboloid_image_focals: {real: 0, image: 7}}]'))).toHaveLength(
      1,
    );
    expect(errors(read('[{name: f, hyperboloid_image_focals: {image: 7}}]'))).toEqual([
      'entity e anchor `f` hyperboloid_image_focals: missing required parameter `real`',
    ]);
  });
  it('requires a name and exactly one position description', () => {
    expect(errors(read('[{position: [0, 0, 0]}]'))).toEqual([
      'entity e anchor: missing required parameter `name`',
    ]);
    expect(errors(read('[{name: a}]'))).toEqual([
      'entity e: anchor `a`: the position description is missing (`position` or `hyperboloid_image_focals`)',
    ]);
    const both = read(
      '[{name: a, position: [0, 0, 0], hyperboloid_image_focals: {real: 1, image: 2}}]',
    );
    expect(errors(both)).toEqual([
      'entity e: anchor `a`: the position description is already defined',
    ]);
    expect(both.anchors).toEqual([]);
  });
  it('rejects unknown keys, non-list values and non-mapping items', () => {
    expect(errors(read('[{name: a, position: [0, 0, 0], size: 1}]'))).toEqual([
      'entity e anchor: unknown parameter `size`',
    ]);
    expect(errors(read('{name: a, position: [0, 0, 0]}'))).toEqual([
      'entity e: `anchors` must be a list of anchors',
    ]);
    expect(errors(read('[a]'))).toEqual(['entity e anchor: expected a mapping']);
  });
  it('forbids `.`, spaces and tabs in names', () => {
    expect(identifierError('a.b')).toMatch('invalid character `.`');
    expect(identifierError('a b')).toMatch('invalid space or tabulation');
    expect(identifierError('a\tb')).toMatch('invalid space or tabulation');
    expect(identifierError('self')).toBeUndefined(); // only entity names reserve `self`
    expect(read('[{name: "a.b", position: [0, 0, 0]}]').anchors).toEqual([]);
  });
  it('accepts any non-empty scalar as a name, by its source text (libyaml has no types)', () => {
    const r = read(
      '[{name: 2025, position: [0, 0, 0]}, {name: 0x1F, position: [0, 0, 0]}, {name: yes, position: [0, 0, 0]}]',
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.anchors.map((a) => a.name)).toEqual(['2025', '0x1F', 'yes']);
    expect(errors(read('[{name: 1.0, position: [0, 0, 0]}]'))).toEqual([
      'entity e: invalid character `.` in the name `1.0`', // not "1"
    ]);
    expect(errors(read('[{name: "", position: [0, 0, 0]}]'))).toEqual([
      'entity e anchor: `name` must be a non-empty string',
    ]);
    // `~` is a non-empty scalar for libyaml; an empty `name:` is not.
    expect(read('[{name: ~, position: [0, 0, 0]}]').anchors.map((a) => a.name)).toEqual(['~']);
    expect(errors(read('[{name: , position: [0, 0, 0]}]'))).toEqual([
      'entity e anchor: `name` must be a non-empty string',
    ]);
    expect(errors(read('[{name: [a], position: [0, 0, 0]}]'))).toEqual([
      'entity e anchor: `name` must be a non-empty string',
    ]);
  });
  it('requires unique names within the entity', () => {
    const r = read('[{name: a, position: [0, 0, 0]}, {name: a, position: [1, 0, 0]}]');
    expect(errors(r)).toEqual(['entity e: an anchor named `a` is already defined in this entity']);
    expect(r.anchors.map((a) => a.index)).toEqual([0]);
  });
});

function allAnchors(roots: readonly SceneEntity[]): { id: string; name: string }[] {
  return roots.flatMap((e) => [
    ...e.anchors.map(({ id, name }) => ({ id, name })),
    ...allAnchors(e.children),
  ]);
}
function outlineAnchors(nodes: readonly OutlineNode[]): string[] {
  return nodes.flatMap((n) => [
    ...(n.kind === 'anchor' ? [n.id] : []),
    ...outlineAnchors(n.children),
  ]);
}

describe('scene model anchors (fixture anchors.yaml)', () => {
  const { doc } = loadYaml(readFixture('anchors.yaml'));
  const m = buildSceneModel(doc);
  it('collects valid anchors of instantiated entities, template instances included', () => {
    expect(m.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(allAnchors(m.roots).map((a) => a.name)).toEqual([
      'aim',
      'secondary_focus',
      'center',
      'corner',
      'corner',
    ]);
    expect(m.roots[0]!.anchors[1]!.position).toEqual([0, 0, 25]);
  });
  it('uses the outline ids, so the tree and the 3D view share the selection', () => {
    const ids = allAnchors(m.roots).map((a) => a.id);
    const outline = outlineAnchors(buildOutline(doc));
    for (const id of ids) expect(outline).toContain(id);
  });
  it('reports an invalid anchor of a template once, not once per instance', () => {
    const text = readFixture('anchors.yaml').replace(
      '{name: corner, position: [0.5, 0.5, 0]}',
      '{name: corner}',
    );
    const d = buildSceneModel(loadYaml(text).doc).diagnostics.filter((x) => x.spec === 'anchors');
    expect(d).toHaveLength(1);
  });
});

describe('numeric and boolean-looking names (libyaml has no types)', () => {
  it('keeps the source text for entity and anchor names in the model and the tree', () => {
    const { doc } = loadYaml(
      '- entity:\n    name: 2025\n    anchors: [{name: on, position: [0, 0, 1]}]\n',
    );
    const m = buildSceneModel(doc);
    expect(m.roots[0]!.name).toBe('2025');
    expect(m.roots[0]!.anchors[0]!.name).toBe('on');
    const [entity] = buildOutline(doc);
    expect(entity!.label).toBe('2025');
    expect(entity!.children[0]!.label).toBe('on');
  });
});
