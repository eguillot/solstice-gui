// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { createAppStore, type AppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { locate } from '../src/model/locate';
import { getValue } from '../src/yaml/nodes';
import { checkComponent, parseDecimal } from '../src/schema/fields';
import { formSections } from '../src/schema/forms';
import type { ParamSchema, ParamSpec } from '../src/schema/params';
import { ANCHOR } from '../src/schema/anchor';
import { CIRCLE, OPERATION } from '../src/schema/clip';
import { ENTITY } from '../src/schema/entity';
import { MATERIAL_SCHEMAS, NORMAL_MAP_PARAMS } from '../src/schema/material';
import { ATMOSPHERE, MEDIUM } from '../src/schema/medium';
import { PIVOT_SCHEMAS, TARGET } from '../src/schema/pivot';
import { CUBOID, CYLINDER, FOCALS, SHAPE_SCHEMAS, SPHERE } from '../src/schema/shapes';
import { SUN, SUN_SHAPES } from '../src/schema/sun';
import { TRANSFORM } from '../src/schema/transform';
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
    formSections(kind, locate(doc, id)?.node, doc).map((s) => [s.title, Object.keys(s.schema)]);

  it('gives an entity its name, its primary with a geometry, and its transform', () => {
    expect(sections('entity', '1/entity')).toEqual([
      ['entity', ['name', 'primary']],
      ['Transform', ['translation', 'rotation']],
    ]);
  });
  it('gives an object its shape parameters and its transform', () => {
    expect(sections('object', '2/entity/geometry/0')).toEqual([
      ['cylinder', ['height', 'radius', 'slices', 'stacks']],
      ['material', []],
      ['virtual', []],
      ['Object transform', ['translation', 'rotation']],
    ]);
  });
  it('leaves structured parameters out and adds hyperbol focals', () => {
    expect(sections('object', '3/entity/geometry/0')).toEqual([
      ['hyperbol', ['slices']],
      ['hyperbol focals', ['real', 'image']],
      ['material', []],
      ['virtual', []],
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
  return render(
    <StoreProvider store={store}>
      <PropertiesPanel />
    </StoreProvider>,
  );
}

describe('properties form', () => {
  // ADR 0007: a value typed waits for a pause; Enter applies it at once.
  it('applies the value typed on Enter, without waiting for a pause', async () => {
    const store = await open(SCENE);
    act(() => {
      store.getState().setFollowTyping('pause');
      store.getState().select('2/entity/geometry/0');
    });
    panel(store);
    const before = store.getState().file?.yaml.text;
    const height = screen.getByLabelText('height');
    fireEvent.change(height, { target: { value: '7.5' } });
    expect(store.getState().file?.yaml.text).toBe(before);
    fireEvent.keyDown(height, { key: 'Enter' });
    expect(store.getState().file?.yaml.text).toContain('height: 7.5');
    expect((height as HTMLInputElement).value).toBe('7.5');
    expect(store.getState().history.undo).toHaveLength(1);
  });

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

  it('is read-only through an alias until the user chooses', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    expect(screen.getByLabelText('size x')).toHaveProperty('readOnly', true);
    expect(screen.getByRole('group', { name: 'Shared node' }).textContent).toMatch(
      /reached through \*g/,
    );
  });

  it('edits all usages: the anchored text changes', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Edit all usages' }));
    expect(screen.getByRole('group', { name: 'Shared node' }).textContent).toMatch(
      /every usage of &g \(1 alias\)/,
    );
    const x = screen.getByLabelText('size x');
    expect(x).toHaveProperty('readOnly', false);
    fireEvent.change(x, { target: { value: '4' } });
    expect(store.getState().file?.yaml.text).toBe(SCENE.replace('[1, 2, 3]', '[4, 2, 3]'));
    expect(store.getState().history.undo.at(-1)?.label).toBe('Set size (all usages)');
    // The choice holds for this selection only.
    act(() => store.getState().select('0/geometry/0'));
    act(() => store.getState().select('1/entity/geometry/0'));
    expect(screen.getByLabelText('size x')).toHaveProperty('readOnly', true);
  });

  it('copies the shared node here, then edits this usage alone', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Copy *g here' }));
    const copied = SCENE.replace(
      '    geometry: *g\n',
      '    geometry:\n      - cuboid: { size: [1, 2, 3] }\n',
    );
    expect(store.getState().file?.yaml.text).toBe(copied);
    expect(store.getState().selection).toBe('1/entity/geometry/0');
    const x = screen.getByLabelText('size x');
    expect(x).toHaveProperty('readOnly', false);
    fireEvent.change(x, { target: { value: '9' } });
    expect(store.getState().file?.yaml.text).toBe(
      copied.replace('      - cuboid: { size: [1, 2, 3] }', '      - cuboid: { size: [9, 2, 3] }'),
    );
    act(() => store.getState().undo());
    act(() => store.getState().undo());
    expect(store.getState().file?.yaml.text).toBe(SCENE);
  });

  it('offers the same choice on a field whose value is an alias', async () => {
    const text =
      '- entity: { name: a, transform: { rotation: &r [0, 0, 45] } }\n- entity: { name: b, transform: { rotation: *r } }\n';
    const store = await open(text);
    act(() => store.getState().select('1/entity'));
    panel(store);
    expect(screen.getByLabelText('rotation z')).toHaveProperty('readOnly', true);
    fireEvent.click(screen.getByRole('button', { name: 'Copy here' }));
    expect(store.getState().file?.yaml.text).toBe(
      text.replace('rotation: *r', 'rotation: [0, 0, 45]'),
    );
    expect(screen.getByLabelText('rotation z')).toHaveProperty('readOnly', false);
  });

  it('says why a copy is refused', async () => {
    const text =
      '- geometry: &g\n    - cuboid: { size: [1, 1, 1] }\n- entity:\n    name: a\n    children: [{ name: b, primary: 0, geometry: *g }]\n';
    const store = await open(text);
    act(() => store.getState().select('1/entity/children/0/geometry/0'));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Copy *g here' }));
    expect(screen.getByRole('alert').textContent).toMatch(/flow collection/);
    expect(store.getState().file?.yaml.text).toBe(text);
  });

  it('warns that editing an anchored node changes its usages', async () => {
    const store = await open(SCENE);
    act(() => store.getState().select('0/geometry/0'));
    panel(store);
    expect(screen.getByText(/also change/).textContent).toMatch(/1 usage\(s\) of &g/);
    expect(screen.getByLabelText('size x')).toHaveProperty('readOnly', false);
  });
});

describe('sun and material forms', () => {
  const TEXT = `- sun: {dni: 1000, pillbox: {half_angle: 0.2664}}
- material: &m
    mirror: {reflectivity: [{wavelength: 0.3, data: 0.9}], slope_error: 0}
- entity:
    name: a
    primary: 0
    geometry:
      - material: *m
        cuboid: {size: [1, 1, 1]}
`;

  it('edits the dni and the sun shape, with the spec bounds', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/sun'));
    panel(store);
    fireEvent.change(screen.getByLabelText('dni'), { target: { value: '950' } });
    fireEvent.change(screen.getByLabelText('half_angle'), { target: { value: '91' } });
    expect(screen.getByRole('alert').textContent).toMatch(/\]0, 90\]/);
    expect(store.getState().file?.yaml.text).toBe(TEXT.replace('dni: 1000', 'dni: 950'));
  });

  it('inserts microfacet from its list and shows a spectrum as a table', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/material'));
    panel(store);
    const microfacet = screen.getByLabelText('microfacet') as HTMLSelectElement;
    expect(microfacet.value).toBe('');
    expect(microfacet.options[0]?.textContent).toBe('default: BECKMANN');
    fireEvent.change(microfacet, { target: { value: 'PILLBOX' } });
    expect(store.getState().file?.yaml.text).toContain(
      'mirror: {reflectivity: [{wavelength: 0.3, data: 0.9}], slope_error: 0, microfacet: PILLBOX}',
    );
    expect(screen.getByLabelText('reflectivity wavelength 1')).toHaveProperty('value', '0.3');
    expect(screen.getByLabelText('reflectivity data 1')).toHaveProperty('value', '0.9');
  });

  it('offers the alias choice on an object material shared through *m', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/entity/geometry/0'));
    panel(store);
    expect(screen.getByLabelText('slope_error')).toHaveProperty('readOnly', true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy here' })[0] as HTMLElement);
    expect(store.getState().file?.yaml.text).toContain(
      '      - material:\n          mirror: {reflectivity: [{wavelength: 0.3, data: 0.9}], slope_error: 0}\n',
    );
    const slope = screen.getByLabelText('slope_error');
    expect(slope).toHaveProperty('readOnly', false);
    fireEvent.change(slope, { target: { value: '0.003' } });
    // The original material keeps its value.
    expect(store.getState().file?.yaml.text).toContain(
      '- material: &m\n    mirror: {reflectivity: [{wavelength: 0.3, data: 0.9}], slope_error: 0}\n',
    );
    expect(store.getState().file?.yaml.text).toContain('slope_error: 0.003}');
  });
});

describe('switching kinds and removing keys', () => {
  const TEXT = `- sun: {dni: 1000, pillbox: {half_angle: 0.2664}}
- material:
    mirror:
      reflectivity: 0.9  # measured
      slope_error: 0.002
      microfacet: PILLBOX
- entity:
    name: a
    transform: {translation: [1, 2, 3], rotation: [0, 0, 90]}
`;

  it('switches the sun shape, to none and back, in one undo step each', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/sun'));
    panel(store);
    fireEvent.change(screen.getByLabelText('shape'), { target: { value: 'buie' } });
    expect(store.getState().file?.yaml.text).toContain('- sun: {dni: 1000, buie: {}}');
    // Nothing is invented: the required csr is blank and reported.
    expect((screen.getByLabelText('csr') as HTMLInputElement).value).toBe('');
    expect(store.getState().file?.scene.diagnostics.map((d) => d.message)).toContain(
      'sun buie: missing required parameter `csr`',
    );
    fireEvent.change(screen.getByLabelText('shape'), { target: { value: '' } });
    expect(store.getState().file?.yaml.text).toContain('- sun: {dni: 1000}');
    expect(store.getState().history.undo).toHaveLength(2);
    act(() => store.getState().undo());
    act(() => store.getState().undo());
    expect(store.getState().file?.yaml.text).toBe(TEXT);
  });

  it('switches a material descriptor, keeping the parameters both share', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/material'));
    panel(store);
    fireEvent.change(screen.getByLabelText('descriptor'), { target: { value: 'matte' } });
    expect(store.getState().file?.yaml.text).toContain(
      '- material:\n    matte:\n      reflectivity: 0.9  # measured\n- entity:',
    );
    expect((screen.getByLabelText('reflectivity') as HTMLInputElement).value).toBe('0.9');
    fireEvent.change(screen.getByLabelText('descriptor'), { target: { value: 'virtual' } });
    expect(store.getState().file?.yaml.text).toContain('- material:\n    virtual: ""\n');
    expect(store.getState().file?.scene.diagnostics).toEqual([]);
  });

  it('removes an optional key so that its default applies', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/material'));
    panel(store);
    // Required keys cannot be removed.
    expect(
      screen.queryByRole('button', { name: 'Remove reflectivity (use the default)' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove microfacet (use the default)' }));
    expect(store.getState().file?.yaml.text).toContain('      slope_error: 0.002\n- entity:');
    expect((screen.getByLabelText('microfacet') as HTMLSelectElement).value).toBe('');
  });

  it('removes a transform component', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/entity'));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Remove rotation (use the default)' }));
    expect(store.getState().file?.yaml.text).toContain('transform: {translation: [1, 2, 3]}');
    expect(screen.queryByRole('button', { name: 'Remove rotation (use the default)' })).toBeNull();
  });

  it('refuses to drop an anchor, and says where to edit', async () => {
    const text = '- sun: {dni: 1, gaussian: &g {std_dev: 0.2}}\n';
    const store = await open(text);
    act(() => store.getState().select('0/sun'));
    panel(store);
    fireEvent.change(screen.getByLabelText('shape'), { target: { value: 'buie' } });
    expect(screen.getByRole('alert').textContent).toMatch(/&g.*YAML tab/);
    expect(store.getState().file?.yaml.text).toBe(text);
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

describe('spectrum form', () => {
  const TEXT = `- spectrum: &s
    - {wavelength: 0.3, data: 0.8}  # UV
    - {wavelength: 0.5, data: 0.9}
- sun: {dni: 1000}
- material:
    mirror: {reflectivity: *s, slope_error: 0}
- material:
    mirror: {reflectivity: 0.9, slope_error: 0}
`;
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';
  const paste = (el: HTMLElement, data: string) =>
    fireEvent.paste(el, { clipboardData: { getData: () => data } });

  it('edits one cell of a top-level spectrum, comments kept', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/spectrum'));
    panel(store);
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(
      /2 point\(s\) from 0.3 to 0.5/,
    );
    fireEvent.change(screen.getByLabelText('spectrum data 1'), { target: { value: '0,85' } });
    expect(text(store)).toContain('data: 0.8}  # UV'); // `0,85` is not a number: not written
    fireEvent.change(screen.getByLabelText('spectrum data 1'), { target: { value: '0.85' } });
    expect(text(store)).toContain('- {wavelength: 0.3, data: 0.85}  # UV\n');
    fireEvent.change(screen.getByLabelText('spectrum wavelength 1'), { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toMatch(/point 1/);
    expect(text(store)).toContain('{wavelength: 0.3, data: 0.85}');
  });

  it('replaces from a spreadsheet paste as one undo step, numbers as pasted', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/spectrum'));
    panel(store);
    paste(
      screen.getByLabelText('Paste spectrum from a spreadsheet'),
      'lambda;R\n0,30;0,81\n\n0,40;0,82\n0,50;0,83\n',
    );
    expect(screen.getByText(/3 point\(s\) read/)).toBeTruthy();
    expect(screen.getByText('lambda;R')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Replace/ }));
    expect(text(store)).toContain(
      '- spectrum: &s\n    - {wavelength: 0.30, data: 0.81}\n    - {wavelength: 0.40, data: 0.82}\n    - {wavelength: 0.50, data: 0.83}\n- sun',
    );
    act(() => store.getState().undo());
    expect(text(store)).toBe(TEXT);
  });

  it('appends, converts nanometres and removes a point', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/spectrum'));
    panel(store);
    paste(screen.getByLabelText('spectrum wavelength 2'), '700\t0.95');
    expect(screen.getByText(/look like nm/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Append' }));
    expect(text(store)).toContain('- {wavelength: 0.7, data: 0.95}\n- sun');
    fireEvent.click(screen.getByRole('button', { name: 'Remove spectrum point 1' }));
    expect(text(store)).not.toContain('# UV');
    expect(text(store)).toContain('- spectrum: &s\n    - {wavelength: 0.5, data: 0.9}\n');
    // The last point stays (Q16).
    fireEvent.click(screen.getByRole('button', { name: 'Remove spectrum point 1' }));
    expect(screen.queryByRole('button', { name: /Remove spectrum point/ })).toBeNull();
  });

  it('refuses an import that would duplicate a wavelength', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/spectrum'));
    panel(store);
    paste(screen.getByLabelText('Paste spectrum from a spreadsheet'), '0.5\t0.7\n');
    expect(screen.getByRole('button', { name: 'Append' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: /^Replace/ })).toHaveProperty('disabled', false);
  });

  it('imports a file', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('0/spectrum'));
    panel(store);
    const input = screen.getByLabelText('Import spectrum from a file');
    const file = new File(['wavelength,data\n0.3,0.5\n0.6,0.6\n'], 'r.csv', { type: 'text/csv' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText(/2 point\(s\) read/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Replace/ }));
    expect(text(store)).toContain('    - {wavelength: 0.6, data: 0.6}\n- sun');
  });

  it('keeps a shared spectrum read-only until a policy is chosen', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/material'));
    panel(store);
    expect(screen.getByLabelText('reflectivity data 1')).toHaveProperty('readOnly', true);
    expect(screen.queryByLabelText('Paste reflectivity from a spreadsheet')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy here' })[0] as HTMLElement);
    expect(text(store)).toContain(
      '    mirror:\n      reflectivity:\n        - {wavelength: 0.3, data: 0.8}  # UV\n        - {wavelength: 0.5, data: 0.9}\n      slope_error: 0\n',
    );
    fireEvent.change(screen.getByLabelText('reflectivity data 2'), { target: { value: '0.7' } });
    expect(text(store)).toContain('        - {wavelength: 0.5, data: 0.7}\n');
    expect(text(store)).toContain(
      '- spectrum: &s\n    - {wavelength: 0.3, data: 0.8}  # UV\n    - {wavelength: 0.5, data: 0.9}\n',
    );
  });

  it('turns a real into a spectrum on request', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('3/material'));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Edit reflectivity per wavelength' }));
    paste(screen.getByLabelText('Paste reflectivity from a spreadsheet'), '0.3\t0.9\n2\t0.95');
    fireEvent.click(screen.getByRole('button', { name: /^Replace/ }));
    expect(text(store)).toContain(
      'mirror: {reflectivity: [{wavelength: 0.3, data: 0.9}, {wavelength: 2, data: 0.95}], slope_error: 0}',
    );
    expect(screen.getByLabelText('reflectivity wavelength 2')).toHaveProperty('value', '2');
  });
});

describe('material sides (spec: solstice-format.md#material)', () => {
  const TEXT = `- sun: {dni: 1000}
- material:
    matte: {reflectivity: 0.5}
- material: {front: {virtual: ""}, back: {matte: {reflectivity: 0.3}}}
`;
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';

  it('makes a material double-sided, then single-sided again, each one undo step', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/material'));
    panel(store);
    const sides = screen.getByLabelText('sides') as HTMLSelectElement;
    expect(sides.value).toBe('single');
    fireEvent.change(sides, { target: { value: 'double' } });
    expect(text(store)).toContain(
      '- material:\n    front:\n      matte: {reflectivity: 0.5}\n    back:\n      matte: {reflectivity: 0.5}\n',
    );
    // Both sides alike: a plain switch back.
    const again = screen.getByLabelText('sides') as HTMLSelectElement;
    expect([...again.options].map((o) => o.textContent)).toEqual(['double-sided', 'single-sided']);
    expect(screen.getByLabelText('front descriptor')).toBeTruthy();
    fireEvent.change(again, { target: { value: 'front' } });
    expect(text(store)).toBe(TEXT);
    act(() => store.getState().undo());
    act(() => store.getState().undo());
    expect(text(store)).toBe(TEXT);
  });

  it('asks which side to keep when they differ', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/material'));
    panel(store);
    const sides = screen.getByLabelText('sides') as HTMLSelectElement;
    expect([...sides.options].map((o) => o.textContent)).toEqual([
      'double-sided',
      'single-sided: keep front',
      'single-sided: keep back',
    ]);
    fireEvent.change(sides, { target: { value: 'back' } });
    expect(text(store)).toContain('- material: {matte: {reflectivity: 0.3}}\n');
  });
});

// spec: solstice-format.md#entity, #anchors — names are identifiers, unique among siblings.
describe('names and anchors', () => {
  const TEXT = `- sun: {dni: 1000}
- entity:
    name: tower
    anchors:
      - {name: aim, position: [0, 0, 10]}
      - {name: low, position: [0, 0, 1]}
- entity:
    name: field
    x_pivot: {target: {anchor: tower.aim}}
- template:
    name: proto
    anchors:
      - name: focal
        hyperboloid_image_focals: {real: 1, image: 2}
`;
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('renames an entity, refusing what the parser rejects', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/entity'));
    panel(store);
    expect(screen.getByText(/Named by pivot targets/).textContent).toMatch(
      /tower\.aim\. Renaming does not update them\./,
    );
    for (const [bad, why] of [
      ['to.wer', /invalid character `\.`/],
      ['to wer', /invalid space or tabulation/],
      ['self', /`self` is reserved/],
      ['field', /another entity has this name/],
    ] as const) {
      type('name', bad);
      expect(screen.getByRole('alert').textContent).toMatch(why);
      expect(text(store)).toBe(TEXT);
    }
    type('name', 'tower2');
    expect(text(store)).toContain('    name: tower2\n');
    expect(screen.getByText(/Still naming/).textContent).toMatch(
      /tower: tower\.aim\. Renaming does not update them: edit them in the YAML tab\./,
    );
  });

  it('edits an anchor, its name unique within the entity', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/entity/anchors/0'));
    panel(store);
    type('name', 'low');
    expect(screen.getByRole('alert').textContent).toMatch(
      /an anchor named `\w+` is already defined in this entity/,
    );
    // `self` is not reserved for anchors.
    type('name', 'self');
    expect(text(store)).toContain('{name: self, position: [0, 0, 10]}');
    expect(screen.queryByRole('button', { name: /Remove position/ })).toBeNull();
    type('position z', '12');
    expect(text(store)).toContain('{name: self, position: [0, 0, 12]}');
  });

  it('gives a template its name and an image-focal anchor its focals', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('3/template/anchors/0'));
    panel(store);
    expect(screen.queryByLabelText('position x')).toBeNull();
    type('image', '3');
    expect(text(store)).toContain('hyperboloid_image_focals: {real: 1, image: 3}');
    cleanup();
    act(() => store.getState().select('3/template'));
    panel(store);
    // `self` is reserved for a template too.
    type('name', 'self');
    expect(screen.getByRole('alert').textContent).toMatch(/reserved/);
    type('name', 'proto2');
    expect(text(store)).toContain('    name: proto2\n');
  });

  it('checks a template against the children of each entity using it (review #51)', async () => {
    const T = `- template: &tmpl
    name: heliostat
- entity:
    name: field
    children: [{name: h1}, *tmpl]
`;
    const store = await open(T);
    act(() => store.getState().select('0/template'));
    panel(store);
    type('name', 'h1');
    expect(screen.getByRole('alert').textContent).toMatch(/another entity has this name/);
    expect(text(store)).toBe(T);
    cleanup();
    // And the other way round.
    act(() => store.getState().select('1/entity/children/0'));
    panel(store);
    type('name', 'heliostat');
    expect(screen.getByRole('alert').textContent).toMatch(/another entity has this name/);
    expect(text(store)).toBe(T);
  });
});

// spec: solstice-format.md#pivots
describe('pivot form', () => {
  const TEXT = `- sun: &sun {dni: 1000}
- entity:
    name: tower
    anchors: [{name: aim, position: [0, 0, 10]}]
- entity:
    name: h1
    x_pivot:
      target: {anchor: tower.aim}
      ref_point: [0, 0, 1]
    children: [{name: m, primary: 0, geometry: [{plane: {}, material: {virtual: ""}}]}]
`;
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';

  it('edits the pivot parameters and switches x_pivot to zx_pivot, keeping the target', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/entity/x_pivot'));
    panel(store);
    expect(screen.getByLabelText('anchor')).toHaveProperty('value', 'tower.aim');
    fireEvent.change(screen.getByLabelText('ref_point z'), { target: { value: '2' } });
    expect(text(store)).toContain('      ref_point: [0, 0, 2]\n');
    fireEvent.change(screen.getByLabelText('pivot'), { target: { value: 'zx_pivot' } });
    expect(text(store)).toContain(
      '    zx_pivot:\n      target: {anchor: tower.aim}\n      ref_point: [0, 0, 2]\n',
    );
  });

  it('switches the target kind: a new target starts empty, a sun target aliases the sun', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/entity/x_pivot'));
    panel(store);
    const kind = screen.getByLabelText('target') as HTMLSelectElement;
    expect([...kind.options].map((o) => o.value)).toEqual([
      'anchor',
      'direction',
      'position',
      'sun',
    ]);
    fireEvent.change(kind, { target: { value: 'direction' } });
    expect(text(store)).toContain('      target: {direction: ""}\n');
    fireEvent.change(screen.getByLabelText('direction x'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('direction y'), { target: { value: '1' } });
    expect(text(store)).toContain('{direction: ""}'); // incomplete: not written
    fireEvent.change(screen.getByLabelText('direction z'), { target: { value: '0' } });
    expect(text(store)).toContain('      target: {direction: [0, 1, 0]}\n');
    fireEvent.change(screen.getByLabelText('target'), { target: { value: 'sun' } });
    expect(text(store)).toContain('      target: {sun: *sun}\n');
  });

  it('shows a shared pivot with the kind and entity of the selected holder (review #52)', () => {
    const doc = parseDocument(
      `- sun: &sun {dni: 1}
- entity: {name: a, zx_pivot: &p {target: {sun: *sun}}, children: [{name: c1}]}
- entity: {name: b, x_pivot: *p, children: [{name: c2}]}
`,
      PARSE_OPTIONS,
    );
    const sections = (id: string) =>
      formSections('pivot', locate(doc, id)?.node, doc, id).map((s) => [
        s.title,
        Object.keys(s.schema),
        getValue(s.base, 'name') && String(getValue(s.base, 'name')),
      ]);
    expect(sections('2/entity/x_pivot')[0]).toEqual(['x_pivot', ['ref_point'], 'b']);
    expect(sections('1/entity/zx_pivot')[0]).toEqual(['zx_pivot', ['ref_point', 'spacing'], 'a']);
  });

  it('adds a missing target from the selector', async () => {
    const store = await open(TEXT.replace('      target: {anchor: tower.aim}\n', ''));
    act(() => store.getState().select('2/entity/x_pivot'));
    panel(store);
    const kind = screen.getByLabelText('target') as HTMLSelectElement;
    expect(kind.value).toBe('');
    fireEvent.change(kind, { target: { value: 'anchor' } });
    expect(text(store)).toContain(
      '    x_pivot:\n      ref_point: [0, 0, 1]\n      target: {anchor: ""}\n',
    );
    fireEvent.change(screen.getByLabelText('anchor'), { target: { value: 'tower.aim' } });
    // The new value keeps the quoting of the empty `""` it replaces.
    expect(text(store)).toContain('      target: {anchor: "tower.aim"}\n');
  });

  it('offers a sun target only when the top-level sun has an anchor to alias', async () => {
    const store = await open(TEXT.replace('- sun: &sun {dni: 1000}', '- sun: {dni: 1000}'));
    act(() => store.getState().select('2/entity/x_pivot'));
    panel(store);
    const kind = screen.getByLabelText('target') as HTMLSelectElement;
    expect([...kind.options].map((o) => o.value)).not.toContain('sun');
  });
});

// spec: solstice-format.md#clip — the polyclip list of a shape.
describe('units (AUD-01, spec: solstice-format.md#units)', () => {
  it('shows W/m² next to dni and ° next to rotation, the length unit once', async () => {
    const store = await open(
      '- sun: {dni: 1000, buie: {csr: 0.1}}\n- entity: {name: a, transform: {rotation: [0, 0, 90]}}\n',
    );
    act(() => store.getState().select('0/sun'));
    const { unmount } = panel(store);
    const described = (label: string) =>
      screen
        .getByLabelText(label)
        .getAttribute('aria-describedby')
        ?.split(' ')
        .map((id) => document.getElementById(id)?.textContent);
    expect(described('dni')).toEqual(['W/m²', SUN.dni?.help]);
    expect(described('csr')).toEqual([SUN_SHAPES.buie.csr.help]);
    expect(screen.queryByText(/scene unit/)).toBeNull();
    unmount();
    act(() => store.getState().select('1/entity'));
    panel(store);
    expect(described('rotation x')).toEqual(['°', TRANSFORM.rotation?.help]);
    expect(described('translation x')).toEqual([TRANSFORM.translation?.help]);
    expect(screen.getAllByText('Lengths: scene unit (usually m)')).toHaveLength(1);
  });

  it('gives each parameter the unit of the spec table, and no other', () => {
    const md = readFileSync('docs/solstice-format.md', 'utf8');
    const rows = md.slice(md.indexOf('### Units'), md.indexOf('## YAML dialect'));
    const table = new Map<string, string>();
    for (const [, unit, names] of rows.matchAll(/^\| (\S+)\s*\| (`.*?)\s*\|$/gm))
      for (const [, name] of (names ?? '').matchAll(/`(\w+)`/g)) table.set(name ?? '', unit ?? '');
    expect(table.size).toBeGreaterThan(10);
    const schemas = [
      SUN,
      ...Object.values(SUN_SHAPES),
      TRANSFORM,
      ...Object.values(SHAPE_SCHEMAS),
      FOCALS,
      CIRCLE,
      ANCHOR,
      ...Object.values(PIVOT_SCHEMAS),
      TARGET,
      ...Object.values(MATERIAL_SCHEMAS),
      MEDIUM,
      ATMOSPHERE,
      ENTITY,
    ] as ParamSchema[];
    for (const schema of schemas)
      for (const [name, spec] of Object.entries(schema))
        expect(spec.unit, name).toBe(table.get(name));
  });
});

describe('help of the parameters (AUD-03)', () => {
  it('has a text for every parameter a form shows', () => {
    const schemas: ParamSchema[] = [
      SUN,
      ...Object.values(SUN_SHAPES),
      TRANSFORM,
      ...Object.values(SHAPE_SCHEMAS),
      FOCALS,
      CIRCLE,
      { operation: OPERATION },
      ANCHOR,
      ...Object.values(PIVOT_SCHEMAS),
      TARGET,
      ...Object.values(MATERIAL_SCHEMAS),
      NORMAL_MAP_PARAMS,
      MEDIUM,
      ATMOSPHERE,
      ENTITY,
    ];
    for (const schema of schemas)
      for (const [name, spec] of Object.entries(schema))
        if (spec.type !== 'external') expect(spec.help, name).toBeTruthy();
  });

  it('describes slope_error, shows its help on request, and names its button', async () => {
    const store = await open('- material: {mirror: {reflectivity: 1, slope_error: 0}}\n');
    act(() => store.getState().select('0/material'));
    panel(store);
    const input = screen.getByRole('textbox', { name: 'slope_error' });
    const id = input.getAttribute('aria-describedby') ?? '';
    const help = document.getElementById(id);
    expect(help?.textContent).toMatch(/^Slope error S, without unit, in \[0, 1\]; 0 = specular/);
    expect(help?.hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Help on slope_error' }));
    expect(help?.hidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Edit slope_error per wavelength' })).toBeTruthy();
  });
});

describe('stepping (AUD-04)', () => {
  const SCENE = '- sun: {dni: 1000}\n- entity: {name: a, transform: {translation: [0, 1, 2]}}\n';
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';
  const entity = async (yaml = SCENE) => {
    const store = await open(yaml);
    act(() => store.getState().select('1/entity'));
    panel(store);
    return store;
  };

  it('steps with the keys, one undo step for a burst', async () => {
    const store = await entity();
    const x = screen.getByLabelText('translation x') as HTMLInputElement;
    x.focus();
    for (const [event, value] of [
      [{ key: 'ArrowUp' }, '1'],
      [{ key: 'ArrowUp', shiftKey: true }, '11'],
      [{ key: 'ArrowUp', altKey: true }, '11.1'],
      [{ key: 'PageDown' }, '1.1'],
      [{ key: 'ArrowDown', altKey: true }, '1'],
    ] as const) {
      fireEvent.keyDown(x, event);
      expect(x.value).toBe(value);
      expect(text(store)).toContain(`translation: [${value}, 1, 2]`);
    }
    act(() => store.getState().undo());
    expect(text(store)).toBe(SCENE);
  });

  it('adds an absent rotation from its default', async () => {
    const store = await entity();
    fireEvent.keyDown(screen.getByLabelText('rotation y'), { key: 'ArrowDown' });
    expect(text(store)).toContain('rotation: [0, -15, 0]');
  });

  it('steps with the wheel in the focused input only', async () => {
    const store = await entity();
    const x = screen.getByLabelText('translation x');
    expect(fireEvent.wheel(x, { deltaY: -100 })).toBe(true);
    expect(text(store)).toBe(SCENE);
    x.focus();
    // Handled: the panel does not scroll.
    expect(fireEvent.wheel(x, { deltaY: -100 })).toBe(false);
    expect(text(store)).toContain('translation: [1, 1, 2]');
    // A trackpad: small deltas add up to a step.
    for (let i = 0; i < 5; i++) fireEvent.wheel(x, { deltaY: 10 });
    expect(text(store)).toContain('translation: [0, 1, 2]');
  });

  it('steps the last focused component with the touch buttons', async () => {
    const store = await entity();
    fireEvent.click(screen.getByRole('button', { name: 'Increase translation x' }));
    fireEvent.focus(screen.getByLabelText('translation z'));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease translation z' }));
    expect(text(store)).toContain('translation: [1, 1, 1]');
    // No draft is left behind: the field follows an undo made elsewhere.
    act(() => store.getState().undo());
    expect(screen.getByLabelText('translation z')).toHaveProperty('value', '2');
  });

  it('does nothing on a read-only field', async () => {
    const yaml = '- geometry: &t {translation: [0, 0, 0]}\n- entity: {name: a, transform: *t}\n';
    const store = await entity(yaml);
    fireEvent.keyDown(screen.getByLabelText('translation x'), { key: 'ArrowUp' });
    expect(text(store)).toBe(yaml);
    expect(screen.queryByRole('button', { name: 'Increase translation x' })).toBeNull();
  });
});

describe('errors of the file on their field (AUD-02)', () => {
  const invalid = (label: string) => screen.getByLabelText(label).getAttribute('aria-invalid');

  it('marks the required parameter a switch leaves missing, until it is typed', async () => {
    const store = await open('- sun: {dni: 1000, pillbox: {half_angle: 0.2664}}\n');
    act(() => store.getState().select('0/sun'));
    panel(store);
    expect(invalid('half_angle')).toBeNull();
    fireEvent.change(screen.getByLabelText('shape'), { target: { value: 'gaussian' } });
    expect(invalid('std_dev')).toBe('true');
    expect(invalid('dni')).toBeNull();
    expect(screen.getByText(/missing required parameter `std_dev`/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('std_dev'), { target: { value: '0.2' } });
    expect(invalid('std_dev')).toBeNull();
    expect(screen.queryByText(/missing required parameter/)).toBeNull();
  });

  it('says what the diagnostic says of an invalid value, optional or not', async () => {
    const store = await open(`- entity:
    name: a
    primary: 0
    geometry:
      - sphere: {radius: -1, slices: 2}
        material: {mirror: {reflectivity: 2}}
`);
    act(() => store.getState().select('0/entity/geometry/0'));
    panel(store);
    const all = store
      .getState()
      .file?.scene.diagnostics.map((d) => d.message)
      .join('\n');
    for (const [label, message] of [
      ['radius', '`radius` = -1 is out of ]0, INF)'],
      ['slices', '`slices` = 2 is out of [4, 4096]'],
      ['reflectivity', '`reflectivity` = 2 is out of [0, 1]'],
      ['slope_error', 'missing required parameter `slope_error`'],
    ] as const) {
      expect(invalid(label), label).toBe('true');
      expect(screen.getByText((t) => t.trim() === message)).toBeTruthy();
      expect(all).toContain(message);
    }
    // An absent optional normal map misses nothing.
    expect(invalid('path')).toBeNull();
  });

  it('marks a missing pivot target, a null direction and an anchor without position', async () => {
    const store = await open(`- entity:
    name: a
    anchors: [{name: x}]
    x_pivot: {}
- entity:
    name: b
    x_pivot: {target: {direction: [0, 0, 0]}}
`);
    const all = store
      .getState()
      .file?.scene.diagnostics.map((d) => d.message)
      .join('\n');
    const shows = (id: string, label: string, message: string) => {
      act(() => store.getState().select(id));
      const { unmount } = panel(store);
      expect(invalid(label), label).toBe('true');
      expect(screen.getByText((t) => t.trim() === message)).toBeTruthy();
      expect(all).toContain(message);
      unmount();
    };
    shows('0/entity/x_pivot', 'target', 'missing required parameter `target`');
    shows('1/entity/x_pivot', 'direction x', '`direction` must not be [0, 0, 0]');
    shows(
      '0/entity/anchors/0',
      'position x',
      'the position description is missing (`position` or `hyperboloid_image_focals`)',
    );
  });

  it('leaves a parent that is not a mapping to its own diagnostic (review #68)', async () => {
    const object = (yaml: string) => `- entity: {name: a, primary: 0, geometry: [{${yaml}}]}\n`;
    for (const [yaml, id, labels, message] of [
      [
        object('sphere: {radius: 1}, material: {mirror: 3}'),
        '0/entity/geometry/0',
        ['reflectivity', 'slope_error', 'path'],
        'expected a mapping',
      ],
      [
        object(
          'sphere: {radius: 1}, material: {mirror: {reflectivity: 1, slope_error: 0, normal_map: 3}}',
        ),
        '0/entity/geometry/0',
        ['path'],
        'normal_map: expected a mapping',
      ],
      ['- sun: {dni: 1000, buie: 3}\n', '0/sun', ['csr'], 'sun buie: expected a mapping'],
    ] as const) {
      const store = await open(yaml);
      act(() => store.getState().select(id));
      const { unmount } = panel(store);
      for (const label of labels) expect(invalid(label), `${yaml} ${label}`).toBeNull();
      expect(screen.queryByText(/missing required parameter/)).toBeNull();
      expect(
        store
          .getState()
          .file?.scene.diagnostics.map((d) => d.message)
          .join('\n'),
      ).toContain(message);
      unmount();
    }
  });

  it('names the missing focals, not the keys under them (review #68)', async () => {
    const store = await open(
      '- entity: {name: a, primary: 0, geometry: [{hyperbol: {clip: [{operation: AND, circle: {radius: 1}}]}, material: {virtual: }}]}\n',
    );
    act(() => store.getState().select('0/entity/geometry/0'));
    panel(store);
    for (const label of ['real', 'image']) expect(invalid(label)).toBe('true');
    expect(
      screen.getAllByText((t) => t.trim() === 'missing required parameter `focals`'),
    ).toHaveLength(2);
    expect(
      store
        .getState()
        .file?.scene.diagnostics.map((d) => d.message)
        .join('\n'),
    ).toContain('hyperbol: missing required parameter `focals`');
  });

  it('says what the diagnostic says of a duplicate name (review #68)', async () => {
    const store = await open(
      '- entity: {name: a, anchors: [{name: x, position: [0, 0, 0]}, {name: x, position: [1, 0, 0]}]}\n- entity: {name: a}\n',
    );
    const all = store
      .getState()
      .file?.scene.diagnostics.map((d) => d.message)
      .join('\n');
    for (const [id, message] of [
      ['1/entity', 'another entity has this name'],
      ['0/entity/anchors/1', 'an anchor named `x` is already defined in this entity'],
    ] as const) {
      act(() => store.getState().select(id));
      const { unmount } = panel(store);
      expect(screen.getByText((t) => t.trim() === message)).toBeTruthy();
      expect(all).toContain(message);
      unmount();
    }
  });
});

describe('clip form', () => {
  const TEXT = `- entity:
    name: e
    primary: 0
    geometry:
    - material: {virtual: ""}
      plane:
        clip:
        - {operation: AND, circle: {radius: 2}}
        - operation: SUB
          vertices: [[-1, -1], [1, -1], [0, 1]]
`;
  const OBJ = '0/entity/geometry/0';
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';
  const ops = () => screen.getAllByLabelText('operation') as HTMLSelectElement[];

  it('edits a polyclip operation, a circle parameter and a vertex in place', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select(OBJ));
    panel(store);
    expect(ops().map((o) => o.value)).toEqual(['AND', 'SUB']);
    fireEvent.change(ops()[1] as HTMLSelectElement, { target: { value: 'AND' } });
    expect(text(store)).toContain('        - operation: AND\n          vertices:');
    fireEvent.change(screen.getByLabelText('radius'), { target: { value: '2.5' } });
    expect(text(store)).toContain('{operation: AND, circle: {radius: 2.5}}');
    fireEvent.change(screen.getByLabelText('vertex 3 y'), { target: { value: '1.5' } });
    expect(text(store)).toContain('[[-1, -1], [1, -1], [0, 1.5]]');
    // An invalid coordinate is shown, not written.
    fireEvent.change(screen.getByLabelText('vertex 1 x'), { target: { value: 'a' } });
    expect(text(store)).toContain('[[-1, -1], [1, -1], [0, 1.5]]');
    expect(screen.getByRole('alert').textContent).toMatch(/vertex 1 x: must be a number/);
  });

  it('adds, moves and removes polyclips, writing nothing the user did not choose', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select(OBJ));
    panel(store);
    fireEvent.click(screen.getByRole('button', { name: 'Add SUB' }));
    expect(text(store)).toContain(
      '          vertices: [[-1, -1], [1, -1], [0, 1]]\n        - {operation: SUB}\n',
    );
    // No contour yet: choosing one adds it empty, reported until filled in.
    const contours = screen.getAllByLabelText('contour') as HTMLSelectElement[];
    fireEvent.change(contours[2] as HTMLSelectElement, { target: { value: 'circle' } });
    expect(text(store)).toContain('        - {operation: SUB, circle: {}}\n');
    fireEvent.change(screen.getAllByLabelText('radius')[1] as HTMLElement, {
      target: { value: '0.3' },
    });
    expect(text(store)).toContain('        - {operation: SUB, circle: { radius: 0.3 }}\n');
    fireEvent.click(screen.getByRole('button', { name: 'Move polyclip 3 up' }));
    expect(text(store)).toContain(
      '        - {operation: SUB, circle: { radius: 0.3 }}\n        - operation: SUB\n',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove polyclip 1' }));
    expect(text(store)).toContain(
      '        clip:\n        - {operation: SUB, circle: { radius: 0.3 }}\n',
    );
    act(() => store.getState().undo());
    expect(text(store)).toContain('        - {operation: AND, circle: {radius: 2}}\n');
  });

  it('switches a contour between circle and vertices', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select(OBJ));
    panel(store);
    const contours = screen.getAllByLabelText('contour') as HTMLSelectElement[];
    expect(contours.map((c) => c.value)).toEqual(['circle', 'vertices']);
    fireEvent.change(contours[0] as HTMLSelectElement, { target: { value: 'vertices' } });
    expect(text(store)).toContain('- {operation: AND, vertices: []}');
    for (const [x, y] of [
      ['0', '0'],
      ['1', '0'],
    ]) {
      fireEvent.change(screen.getAllByLabelText('new vertex x')[0] as HTMLElement, {
        target: { value: x },
      });
      fireEvent.change(screen.getAllByLabelText('new vertex y')[0] as HTMLElement, {
        target: { value: y },
      });
      fireEvent.click(screen.getAllByRole('button', { name: 'Add the vertex' })[0] as HTMLElement);
    }
    expect(text(store)).toContain('- {operation: AND, vertices: [[0, 0], [1, 0]]}');
    expect(screen.getAllByRole('alert')[0]?.textContent).toMatch(/at least 3 vertices \(2 now\)/);
  });

  it('keeps the only polyclip of a required clip, and lets an optional one go', async () => {
    const store = await open(`- entity:
    name: e
    primary: 0
    geometry:
    - material: {virtual: ""}
      hemisphere: {radius: 1, clip: [{operation: SUB, circle: {radius: 0.4}}]}
`);
    act(() => store.getState().select(OBJ));
    panel(store);
    expect(screen.queryByRole('button', { name: 'Remove polyclip 1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove clip' }));
    expect(text(store)).toContain('hemisphere: {radius: 1}\n');
    expect(screen.getByText('No clip: the whole surface is kept.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add AND' }));
    expect(text(store)).toContain('hemisphere: {radius: 1, clip: [{operation: AND}]}\n');
  });

  it('reports a polyclip list shared through an alias until a policy is chosen', async () => {
    const store = await open(`- entity:
    name: e
    primary: 0
    geometry:
    - material: {virtual: ""}
      plane: {clip: &c [{operation: AND, circle: {radius: 1}}]}
    - material: {virtual: ""}
      plane: {clip: *c}
`);
    act(() => store.getState().select('0/entity/geometry/1'));
    panel(store);
    expect(screen.getByText('*c', { selector: 'code' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add AND' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit all usages' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add SUB' }));
    expect(text(store)).toContain(
      'clip: &c [{operation: AND, circle: {radius: 1}}, {operation: SUB}]}',
    );
  });
});

// spec: solstice-format.md#normal-map — `normal_map: {path: PATH}`, optional.
describe('normal map form', () => {
  const TEXT = `- sun: {dni: 1}
- material:
    matte:
      reflectivity: 0.5
- material: {mirror: {reflectivity: 1, slope_error: 0, normal_map: {path: bumps.ppm}}}
- material: {virtual: ""}
`;
  const text = (store: AppStore) => store.getState().file?.yaml.text ?? '';

  it('adds a normal map by typing its path, and removes it whole', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('1/material'));
    panel(store);
    expect(screen.getByText(/type a value to add one/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('path'), { target: { value: 'maps/n.ppm' } });
    expect(text(store)).toContain(
      '    matte:\n      reflectivity: 0.5\n      normal_map: { path: maps/n.ppm }\n',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove normal_map' }));
    expect(text(store)).toBe(TEXT);
  });

  it('edits the path in place', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('2/material'));
    panel(store);
    expect(screen.getByLabelText('path')).toHaveProperty('value', 'bumps.ppm');
    fireEvent.change(screen.getByLabelText('path'), { target: { value: 'b2.ppm' } });
    expect(text(store)).toContain('normal_map: {path: b2.ppm}}}');
  });

  it('does not invite to type one in a read-only form (review #54)', async () => {
    const store = await open(`- geometry: &g
    - sphere: {radius: 1}
      material: {matte: {reflectivity: 0.5}}
- entity: {name: a, primary: 0, geometry: *g}
`);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    expect(screen.getByLabelText('path')).toHaveProperty('readOnly', true);
    expect(screen.queryByText(/type a value to add one/)).toBeNull();
  });

  it('offers none on virtual', async () => {
    const store = await open(TEXT);
    act(() => store.getState().select('3/material'));
    panel(store);
    expect(screen.queryByLabelText('path')).toBeNull();
  });
});

// spec: solstice-format.md#stl, #normal-map — paths relative to the run folder (Q5).
describe('choosing a file', () => {
  const PROJECT =
    '- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: {matte: {reflectivity: 1, normal_map: {path: n.ppm}}}, stl: {path: old.stl}}]}\n';
  const openProject = async (...paths: string[]) => {
    const store = createAppStore();
    const files = paths.map((path) => ({ path, blob: new Blob(['']) }));
    await store.getState().openFiles([{ path: 'p/s.yaml', blob: new Blob([PROJECT]) }, ...files]);
    act(() => store.getState().select('1/entity/geometry/0'));
    panel(store);
    return store;
  };

  it('offers the opened files with the right extension, and writes the path', async () => {
    const store = await openProject('p/meshes/a, b.stl', 'c.stl', 'p/n.ppm');
    const [stl, ppm] = screen.getAllByLabelText('Choose the file of path') as HTMLSelectElement[];
    if (!stl || !ppm) throw new Error('no menu');
    const options = (s: HTMLSelectElement) => [...s.options].slice(1).map((o) => o.value);
    expect(options(stl)).toEqual(['../c.stl', 'meshes/a, b.stl']);
    expect(options(ppm)).toEqual(['n.ppm']);
    expect([stl.value, ppm.value]).toEqual(['', 'n.ppm']); // `old.stl` is not opened
    fireEvent.change(stl, { target: { value: 'meshes/a, b.stl' } });
    expect(store.getState().file?.yaml.text).toBe(PROJECT.replace('old.stl', '"meshes/a, b.stl"'));
    expect(store.getState().file?.stl.has('meshes/a, b.stl')).toBe(true);
    expect(stl.value).toBe('meshes/a, b.stl');
  });

  it('shows no menu when no such file is opened', async () => {
    await openProject();
    expect(screen.queryByLabelText('Choose the file of path')).toBeNull();
  });
});
