import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { isPair, isScalar, visit, type Scalar } from 'yaml';
import { createAppStore, type AppStore, type InputFile } from '../src/app/store';
import { EXAMPLES, readExample } from './helpers';

// ADR 0007: every edit is a text patch in the store's history; the model,
// outline and STL entries are derived again from the new text.

const file = (path: string, text: string | ArrayBuffer): InputFile => ({
  path,
  blob: new Blob([text]),
});
const EXAMPLE = readExample('heliostat-field.yaml');
const STL = readFileSync(join(EXAMPLES, 'assets/control-room.stl'), 'utf8');
const FILES = [
  file('examples/heliostat-field.yaml', EXAMPLE),
  file('examples/assets/control-room.stl', STL),
];

let store: AppStore;
const state = () => store.getState();
const text = () => state().file?.yaml.text ?? '';
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Source range of the value of the first `key:` pair whose value is a scalar. */
function valueRange(key: string): [number, number] {
  const doc = state().file?.yaml.doc;
  if (!doc) throw new Error('no file');
  let found: [number, number] | undefined;
  visit(doc, {
    Pair(_, pair) {
      if (found || !isPair(pair) || !isScalar(pair.key) || pair.key.value !== key) return;
      const v = pair.value as Scalar | undefined;
      if (isScalar(v) && v.range) found = [v.range[0], v.range[1]];
    },
  });
  if (!found) throw new Error(`no scalar value for ${key}`);
  return found;
}

const cylinderRadius = () => {
  const tower = state().file?.scene.roots.find((e) => e.name === 'tower');
  return tower?.objects[0]?.params?.['radius'];
};

beforeEach(async () => {
  store = createAppStore();
  await state().openFiles(FILES);
});

describe('edits', () => {
  it('patch the text, re-derive the model, and undo exactly', () => {
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3.5' }], { label: 'Edit radius' });
    expect(cylinderRadius()).toBe(3.5);
    // Only the edited line differs (ADR 0002: minimal diff).
    const before = EXAMPLE.split('\n');
    const after = text().split('\n');
    expect(after.length).toBe(before.length);
    const changed = after.flatMap((l, i) => (l === before[i] ? [] : [i]));
    expect(changed).toEqual([40]);
    expect(after[40]).toBe('      cylinder: {radius: 3.5, height: 40, slices: 32}');

    state().undo();
    expect(text()).toBe(EXAMPLE);
    expect(cylinderRadius()).toBe(2);
    state().redo();
    expect(cylinderRadius()).toBe(3.5);
  });

  it('keep loaded STL meshes across unrelated edits', async () => {
    const loaded = state().file?.stl.get('assets/control-room.stl');
    expect(loaded?.status).toBe('ok');
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3' }], { label: 'Edit radius' });
    expect(state().file?.stl.get('assets/control-room.stl')).toBe(loaded);
    await tick();
    expect(state().file?.stl.get('assets/control-room.stl')).toBe(loaded);
  });

  it('resolve and load an STL reference introduced by an edit', async () => {
    const at = text().indexOf('assets/control-room.stl');
    state().edit([{ start: at, end: at + 'assets/control-room.stl'.length, insert: 'gone.stl' }], {
      label: 'Edit path',
    });
    expect(state().file?.stl.get('gone.stl')?.status).toBe('missing');
    state().undo();
    // The entry for the restored path is loaded again (or kept loading).
    await tick();
    await tick();
    expect(state().file?.stl.get('assets/control-room.stl')?.status).toBe('ok');
  });

  it('make the selection follow its node through an insertion above it', () => {
    const control = state().file?.outline.find((n) => n.label === 'control_room');
    state().select(control?.id ?? null);
    state().edit([{ start: 0, end: 0, insert: '- spectrum: &s []\n' }], { label: 'Insert' });
    const now = state().file?.outline.find((n) => n.id === state().selection);
    expect(now?.label).toBe('control_room');
    expect(state().selection).not.toBe(control?.id);
    state().undo();
    expect(state().selection).toBe(control?.id);
  });

  it('keep the selection when the node still exists, drop it otherwise', () => {
    const tower = state().file?.outline.find((n) => n.label === 'tower');
    expect(tower).toBeDefined();
    state().select(tower?.id ?? null);
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3' }], { label: 'Edit radius' });
    expect(state().selection).toBe(tower?.id);
    state().select('99/entity');
    state().edit([{ start, end, insert: '4' }], { label: 'Edit radius' });
    expect(state().selection).toBeNull();
  });

  it('mark a file edited until its text is back to the original', () => {
    expect(state().edited.size).toBe(0);
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3' }], { label: 'Edit radius' });
    expect([...state().edited]).toEqual(['examples/heliostat-field.yaml']);
    state().undo();
    expect(state().edited.size).toBe(0);
  });

  it('treat an export as a save: edited again only after a change or an undo past it', () => {
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3' }], { label: 'Edit radius' });
    state().markSaved();
    expect(state().edited.size).toBe(0);
    state().undo(); // back to the file as read, which differs from the saved text
    expect([...state().edited]).toEqual(['examples/heliostat-field.yaml']);
    state().redo();
    expect(state().edited.size).toBe(0);
  });

  it('record a whole-text replacement as one minimal step', () => {
    const next = EXAMPLE.replace('radius: 2,', 'radius: 2.25,');
    state().replaceText(next, { label: 'Typing', mergeKey: 'typing' });
    expect(text()).toBe(next);
    expect(state().history.undo).toHaveLength(1);
    expect(state().history.undo[0]?.patches).toEqual([
      {
        start: EXAMPLE.indexOf('radius: 2,') + 9,
        end: EXAMPLE.indexOf('radius: 2,') + 9,
        insert: '.25',
      },
    ]);
    state().replaceText(next, { label: 'Typing' }); // no change, no step
    expect(state().history.undo).toHaveLength(1);
  });

  it('survive a syntax error and recover on undo', () => {
    state().edit([{ start: 0, end: 0, insert: '{{{' }], { label: 'Typing' });
    expect(state().file?.yaml.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    state().undo();
    expect(text()).toBe(EXAMPLE);
    expect(state().file?.yaml.diagnostics).toEqual([]);
  });

  it('keep the edits of the run folder change', async () => {
    const [start, end] = valueRange('radius');
    state().edit([{ start, end, insert: '3' }], { label: 'Edit radius' });
    await state().setRunDir('');
    expect(cylinderRadius()).toBe(3);
    expect(state().history.undo).toHaveLength(1);
  });
});

describe('several scenes', () => {
  const a = '- sun: {dni: 1}\n';
  const b = '- sun: {dni: 2}\n';
  beforeEach(async () => {
    await state().openFiles([file('a.yaml', a), file('b.yaml', b)], 'a.yaml');
  });

  it('keep the text and history of each scene when switching', async () => {
    state().edit([{ start: 13, end: 14, insert: '5' }], { label: 'Edit dni' });
    await state().switchTo('b.yaml');
    expect(text()).toBe(b);
    expect(state().history.undo).toHaveLength(0);
    await state().switchTo('a.yaml');
    expect(text()).toBe('- sun: {dni: 5}\n');
    state().undo();
    expect(text()).toBe(a);
  });

  it('start afresh when files are opened again', async () => {
    state().edit([{ start: 13, end: 14, insert: '5' }], { label: 'Edit dni' });
    await state().openFiles([file('a.yaml', a)]);
    expect(text()).toBe(a);
    expect(state().history.undo).toHaveLength(0);
  });
});
