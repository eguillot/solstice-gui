// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { createAppStore, type AppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { locate } from '../src/model/locate';
import { checkComponent, parseDecimal } from '../src/schema/fields';
import { formSections } from '../src/schema/forms';
import type { ParamSpec } from '../src/schema/params';
import { CUBOID, CYLINDER, SPHERE } from '../src/schema/shapes';
import { PARSE_OPTIONS } from '../src/yaml/load';
import { PropertiesPanel } from '../src/ui/PropertiesPanel';

afterEach(cleanup);

const p = (s: Readonly<Record<string, ParamSpec>>, k: string): ParamSpec => {
  const spec = s[k];
  if (!spec) throw new Error(k);
  return spec;
};

describe('parseDecimal', () => {
  it('accepts plain decimals', () => {
    expect(['1', '-2.5', '+.5', '5.', '3e-4', '1E3'].map(parseDecimal)).toEqual([
      1, -2.5, 0.5, 5, 3e-4, 1000,
    ]);
  });
  it('rejects spellings YAML 1.1 reads differently (Q13)', () => {
    for (const t of ['017', '0x10', '1_000', '1:30', '.inf', '.nan', '1,5', '', 'abc']) {
      expect(parseDecimal(t), t).toBeUndefined();
    }
  });
});

describe('checkComponent', () => {
  // spec: solstice-format.md#cuboid — size components > 0.
  it('applies open lower bounds', () => {
    expect(checkComponent(p(CUBOID, 'size'), '0')).toMatch(/\]0, INF\)/);
    expect(checkComponent(p(CUBOID, 'size'), '0.001')).toBeUndefined();
  });
  // spec: solstice-format.md#cylinder — slices in [4, 4096].
  it('applies closed bounds and integers', () => {
    const slices = p(CYLINDER, 'slices');
    expect(checkComponent(slices, '3')).toMatch(/\[4, 4096\]/);
    expect(checkComponent(slices, '4')).toBeUndefined();
    expect(checkComponent(slices, '4096')).toBeUndefined();
    expect(checkComponent(slices, '4097')).toMatch(/\[4, 4096\]/);
    expect(checkComponent(slices, '8.5')).toMatch(/integer/);
    expect(checkComponent(slices, '1e3')).toMatch(/integer/);
  });
  // spec: solstice-format.md#sphere — stacks in [2, 4096].
  it('uses each schema bound', () => {
    expect(checkComponent(p(SPHERE, 'stacks'), '1')).toMatch(/\[2, 4096\]/);
  });
  it('requires a value', () => {
    expect(checkComponent(p(CYLINDER, 'radius'), ' ')).toMatch(/required/);
  });
  it('keeps strings plain scalars', () => {
    const path: ParamSpec = { type: 'string', spec: 'stl' };
    expect(checkComponent(path, 'meshes/a b.stl')).toBeUndefined();
    expect(checkComponent(path, '*x')).toMatch(/YAML syntax/);
    expect(checkComponent(path, 'a: b')).toMatch(/YAML syntax/);
  });
});

const SCENE = `- geometry: &g
    - cuboid: { size: [1, 2, 3] }
- entity:
    name: a
    primary: 0
    geometry: *g
- entity:
    name: b
    primary: 0
    geometry:
      - cylinder: { height: 2, radius: 0.5 }
        material: { virtual: }
- entity:
    name: h
    primary: 0
    geometry:
      - hyperbol:
          focals: { real: 1, image: 2 }
          clip: [{ operation: AND, circle: { radius: 1 } }]
        material: { virtual: }
`;

describe('formSections', () => {
  const doc = parseDocument(SCENE, PARSE_OPTIONS);
  const sections = (kind: 'entity' | 'object', id: string) =>
    formSections(kind, locate(doc, id)?.node).map((s) => [s.title, Object.keys(s.schema)]);

  it('gives an entity its transform', () => {
    expect(sections('entity', '1/entity')).toEqual([['Transform', ['translation', 'rotation']]]);
  });
  it('gives an object its shape parameters and its transform', () => {
    expect(sections('object', '2/entity/geometry/0')).toEqual([
      ['cylinder', ['height', 'radius', 'slices', 'stacks']],
      ['Object transform', ['translation', 'rotation']],
    ]);
  });
  it('leaves structured parameters out and adds hyperbol focals', () => {
    expect(sections('object', '3/entity/geometry/0')).toEqual([
      ['hyperbol', ['slices']],
      ['hyperbol focals', ['real', 'image']],
      ['Object transform', ['translation', 'rotation']],
    ]);
  });
  it('records aliases and shared anchors on the way', () => {
    const viaAlias = locate(doc, '1/entity/geometry/0');
    expect(viaAlias?.viaAliases).toEqual(['g']);
    const atAnchor = locate(doc, '0/geometry/0');
    expect(atAnchor?.viaAliases).toEqual([]);
    expect(atAnchor?.sharedAnchors).toEqual([{ name: 'g', usages: 1 }]);
  });
});

async function open(text: string): Promise<AppStore> {
  const store = createAppStore();
  await store.getState().openFiles([{ path: 's.yaml', blob: new Blob([text]) }]);
  return store;
}

function panel(store: AppStore) {
  render(
    <StoreProvider store={store}>
      <PropertiesPanel />
    </StoreProvider>,
  );
}

describe('properties form', () => {
  it('patches the YAML as the user types, one undo step per field', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('2/entity/geometry/0'));
    panel(store);
    const height = screen.getByLabelText('height');
    expect((height as HTMLInputElement).value).toBe('2');
    fireEvent.change(height, { target: { value: '2.' } });
    fireEvent.change(height, { target: { value: '2.5' } });
    expect(store.getState().file?.yaml.text).toContain('{ height: 2.5, radius: 0.5 }');
    expect(store.getState().history.undo).toHaveLength(1);
    act(() => store.getState().undo());
    expect(store.getState().file?.yaml.text).toBe(SCENE);
  });

  it('shows bound errors and leaves the YAML at the last valid value', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('2/entity/geometry/0'));
    panel(store);
    fireEvent.change(screen.getByLabelText('radius'), { target: { value: '-1' } });
    expect(screen.getByRole('alert').textContent).toMatch(/must be in \]0, INF\)/);
    expect(store.getState().file?.yaml.text).toBe(SCENE);
  });

  it('inserts an absent key, filling blank components with the default', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('2/entity'));
    panel(store);
    fireEvent.change(screen.getByLabelText('translation z'), { target: { value: '10' } });
    expect(store.getState().file?.yaml.text).toContain(
      '        material: { virtual: }\n    transform: { translation: [0, 0, 10] }\n',
    );
  });

  it('maps Ctrl+Z / Ctrl+Shift+Z in a field to the store history (review #21)', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('2/entity/geometry/0'));
    panel(store);
    const height = screen.getByLabelText('height');
    fireEvent.change(height, { target: { value: '25' } });
    fireEvent.keyDown(height, { key: 'z', ctrlKey: true });
    expect(store.getState().file?.yaml.text).toBe(SCENE);
    expect((height as HTMLInputElement).value).toBe('2');
    expect(store.getState().history.redo).toHaveLength(1);
    fireEvent.keyDown(height, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect((height as HTMLInputElement).value).toBe('25');
  });

  it('is read-only through an alias', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    expect(screen.getByLabelText('size x')).toHaveProperty('readOnly', true);
    expect(screen.getByText(/Read-only: shared through \*g/)).toBeTruthy();
  });

  it('warns that editing an anchored node changes its usages', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('0/geometry/0'));
    panel(store);
    expect(screen.getByText(/also change/).textContent).toMatch(/1 usage\(s\) of &g/);
    expect(screen.getByLabelText('size x')).toHaveProperty('readOnly', false);
  });
});

describe('reveal', () => {
  it('bumps a counter even when the selection does not change', async () => {
    const store = await open(SCENE);
    store.getState().reveal('1/entity');
    store.getState().reveal('1/entity');
    expect(store.getState().selection).toBe('1/entity');
    expect(store.getState().revealTick).toBe(2);
  });
});
