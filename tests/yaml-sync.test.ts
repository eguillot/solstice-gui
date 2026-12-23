import { ChangeSet, EditorState, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { applyPatches } from '../src/edit/patch';
import { buildOutline } from '../src/model/outline';
import { nodeAt, paneText, patchesOf } from '../src/ui/yamlSync';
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
    const patches = patchesOf(changes, doc.toString());
    expect(patches).toHaveLength(3);
    expect(applyPatches(doc.toString(), patches)).toBe(changes.apply(doc).toString());
  });

  it('gives nothing for an empty change', () => {
    expect(patchesOf(ChangeSet.empty(3), 'abc')).toEqual([]);
  });

  it('edits a CRLF or mixed text at the same place, with its own line breaks', () => {
    for (const text of ['a: 1\r\nb: 2\r\nc: 3\r\n', 'a: 1\nb: 2\r\nc: 3\n']) {
      const { doc } = paneText(text);
      const run = (from: number, to: number, insert: string) => {
        const changes = ChangeSet.of([{ from, to, insert }], doc.length);
        return applyPatches(text, patchesOf(changes, text));
      };
      const b = doc.indexOf('b: 2');
      const inText = text.indexOf('b: 2');
      const [head, tail] = [text.slice(0, inText), text.slice(inText + 4)];
      expect(run(b + 4, b + 4, ' ')).toBe(`${head}b: 2 ${tail}`);
      expect(run(b + 3, b + 4, '5\nd: 6')).toBe(`${head}b: 5\r\nd: 6${tail}`);
      // Joining two lines removes the whole break.
      expect(run(b + 4, b + 5, '')).toBe(`${head}b: 2c: 3${text.endsWith('\r\n') ? '\r\n' : '\n'}`);
      // Several places at once.
      const both = ChangeSet.of(
        [
          { from: 0, to: 1, insert: 'x' },
          { from: b, to: b + 1, insert: 'y' },
        ],
        doc.length,
      );
      expect(applyPatches(text, patchesOf(both, text))).toBe(
        text.replace('a', 'x').replace('b', 'y'),
      );
    }
  });
});

describe('paneText', () => {
  it('has the text of CodeMirror, whatever the line breaks', () => {
    const text = '\r\na\nb\rc\r\n\r\n😀d\r\n';
    const { doc, toPane, toText } = paneText(text);
    expect(doc).toBe(EditorState.create({ doc: text }).doc.toString());
    for (let i = 0; i <= doc.length; i++) {
      expect(toPane(toText(i))).toBe(i);
      expect(text.slice(toText(i)).replace(/\r\n?/g, '\n')).toBe(doc.slice(i));
    }
    // Between the two characters of a break: before it.
    expect(toPane(1)).toBe(0);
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
