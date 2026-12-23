import { ChangeSet, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { applyPatches } from '../src/edit/patch';
import { buildOutline } from '../src/model/outline';
import { nodeAt, patchesOf } from '../src/ui/yamlSync';
import { loadYaml } from '../src/yaml/load';

// ADR 0007: the YAML pane turns CodeMirror changes into store patches, and
// the cursor into an outline selection.

describe('patchesOf', () => {
  it('turns a multi-range CodeMirror change into patches giving the same text', () => {
    const doc = Text.of(['- sun: {dni: 1000}', '- entity: {name: a, primary: 0}']);
    const changes = ChangeSet.of(
      [
        { from: 2, to: 5, insert: 'moon' },
        { from: 13, to: 17, insert: '9' },
        { from: doc.length, insert: '\n# end' },
      ],
      doc.length,
    );
    const patches = patchesOf(changes);
    expect(patches).toHaveLength(3);
    expect(applyPatches(doc.toString(), patches)).toBe(changes.apply(doc).toString());
  });

  it('gives nothing for an empty change', () => {
    expect(patchesOf(ChangeSet.empty(3))).toEqual([]);
  });
});

describe('nodeAt', () => {
  const text =
    '- template: &t\n    name: t\n    primary: 0\n    geometry: [{material: {virtual: ""}, cuboid: {size: [1, 1, 1]}}]\n' +
    '- entity:\n    name: e\n    primary: 0\n    children: [*t]\n';
  const outline = buildOutline(loadYaml(text).doc);

  it('finds the deepest node under the cursor', () => {
    expect(nodeAt(outline, text.indexOf('cuboid'))?.kind).toBe('object');
    expect(nodeAt(outline, text.indexOf('name: e'))?.label).toBe('e');
  });

  it('selects the written template, not an alias usage of it', () => {
    const hit = nodeAt(outline, text.indexOf('name: t'));
    expect(hit?.viaAlias).toBeUndefined();
    expect(hit?.label).toBe('t');
  });

  it('takes the node that starts where another ends', () => {
    const flow = '[{sun: {dni: 1000}},{material: &m {virtual: ""}}]';
    const at = (needle: string) =>
      nodeAt(buildOutline(loadYaml(flow).doc), flow.indexOf(needle))?.kind;
    expect(at('sun')).toBe('sun');
    expect(at('material')).toBe('material');
  });

  it('finds nothing between top-level items', () => {
    expect(nodeAt(outline, 0)).toBeUndefined();
  });
});
