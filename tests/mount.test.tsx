// @vitest-environment jsdom
import { act, fireEvent, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type EditorHandle, type MountOptions } from '../src/app/mount';
import { ALL_BUTTONS } from '../src/app/options';

// ADR 0006 rules 1 and 3 — mount() is the entry point; I/O through options and callbacks.

// The 3D view needs WebGL, absent from jsdom; it is covered by the e2e tests.
vi.mock('../src/ui/Viewport', () => ({ Viewport: () => null }));
// The layout follows the container's size (useLayoutSize); jsdom has no ResizeObserver.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
);
// The outline scrolls the revealed node into view; jsdom does no layout.
Element.prototype.scrollIntoView = () => {};

const SCENE =
  '- entity: {name: box, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: {virtual: ""}}]}\n' +
  '- sun: {dni: 1000}\n';
const STL = new TextEncoder().encode(
  'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\n' +
    'endloop\nendfacet\nendsolid t\n',
);
const handles: EditorHandle[] = [];
const host = () => {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
};
const open = async (...args: Parameters<typeof mount>) => {
  const h = mount(...args);
  handles.push(h);
  await act(() => h.ready);
  return h;
};

afterEach(() => {
  act(() => handles.splice(0).forEach((h) => h.unmount()));
  document.body.innerHTML = '';
});

describe('mount', () => {
  it('shows the given YAML and returns its text untouched', async () => {
    const el = host();
    const h = await open(el, { yaml: { path: 'scene.yaml', text: SCENE } });
    expect(h.getText()).toBe(SCENE);
    expect(el.querySelector('.solstice-gui')).not.toBeNull();
    expect(el.textContent).toContain('box');
  });

  it('hides the file buttons unless asked', async () => {
    const plain = host();
    await open(plain);
    expect(plain.textContent).not.toContain('Open files');
    expect(plain.textContent).not.toContain('Load example');
    expect(plain.textContent).not.toContain('Export');
    expect(plain.textContent).not.toContain('Solstice GUI');
    const full = host();
    await open(full, {
      toolbar: ALL_BUTTONS,
      examples: [{ id: 'mine', title: 'My scene', load: () => Promise.resolve([]) }],
    });
    expect(full.textContent).toContain('Open files');
    expect(full.textContent).toContain('Load example');
    expect(full.textContent).toContain('My scene');
    expect(full.textContent).toContain('Export');
    expect(full.textContent).toContain('Solstice GUI');
  });

  it('offers "Run from" only when the host does not state the run folder', async () => {
    const yaml = { path: 'plant/a.yaml', text: SCENE };
    const runFrom = (el: HTMLElement) => within(el).queryByLabelText('Run folder');
    const stated = host();
    const h = await open(stated, { yaml, runDir: '' });
    expect(runFrom(stated)).toBeNull();
    await act(() => h.setYaml({ path: 'plant/b.yaml', text: SCENE }));
    expect(runFrom(stated)).toBeNull();
    const free = host();
    await open(free, { yaml });
    // Still there once used, to change it back.
    fireEvent.change(runFrom(free) as HTMLElement, { target: { value: '' } });
    await vi.waitFor(() => expect(runFrom(free)).toHaveProperty('value', ''));
  });

  it('keeps the run folder the host states for a scene picked in the editor', async () => {
    const blob = new Blob([SCENE.replace('box', 'picked')]);
    const examples = [
      { id: 'x', title: 'X', load: () => Promise.resolve([{ path: 'demo/x.yaml', blob }]) },
    ];
    const pick = async (options: MountOptions) => {
      const el = host();
      const h = await open(el, { examples, ...options });
      fireEvent.change(within(el).getByLabelText('Load example'), { target: { value: 'x' } });
      await act(() => vi.waitFor(() => expect(h.getText()).toContain('picked')));
      return within(el).queryByLabelText('Run folder');
    };
    // Stated, with or without a scene open before: no menu to change it.
    expect(await pick({ runDir: '' })).toBeNull();
    expect(await pick({ runDir: '', yaml: { path: 'a.yaml', text: SCENE } })).toBeNull();
    // Not stated: the folder of the scene.
    expect(await pick({})).toHaveProperty('value', 'demo');
  });

  it('shows the layout switch when asked, or where the panes do not fit', async () => {
    const yaml = { path: 'a.yaml', text: SCENE };
    const names = (el: HTMLElement) =>
      within(within(el).getByRole('group', { name: 'Panes' }))
        .getAllByRole('button')
        .map((b) => b.textContent);
    // jsdom has no layout: every element measures 0, a compact container.
    const phone = host();
    await open(phone, { yaml });
    expect(names(phone)).toEqual(['Text', '3D']);
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1300);
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    try {
      const wide = host();
      await open(wide, { yaml });
      expect(within(wide).queryByRole('group', { name: 'Panes' })).toBeNull();
      const asked = host();
      await open(asked, { yaml, toolbar: { focus: true } });
      expect(names(asked)).toEqual(['Text', 'Both', '3D']);
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('selects the node at the place of a Solstice error', async () => {
    const onSelect = vi.fn();
    const el = host();
    const yaml = { path: 'a.yaml', text: `# none\n${SCENE}` };
    const h = await open(el, { yaml, onSelect });
    let id: string | null = null;
    act(() => void (id = h.selectAt(2, 60))); // in the cuboid
    expect(id).toBe('0/entity/geometry/0');
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id, kind: 'object' }));
    expect(within(el).getByLabelText('size x')).toBeTruthy();
    // No node there: the selection stays.
    act(() => void (id = h.selectAt(1, 1)));
    expect(id).toBeNull();
    act(() => void (id = h.selectAt(99)));
    expect(id).toBeNull();
    expect(onSelect).toHaveBeenCalledTimes(1);
    act(() => void (id = h.selectAt(3)));
    expect(id).toBe('1/sun');
    act(() => h.unmount());
    expect(h.selectAt(3)).toBeNull();
  });

  it('selects from the places of an error message, broken YAML included', async () => {
    // "9:10: invalid floating point number `abc'", "by 9:5", "by 8:3".
    const text =
      '# 1\n# 2\n# 3 😀\n# 4\n# 5\n# 6\n\n- sun: &sun\n    dni: abc\n' +
      '- template: &t {name: t, primary: 1, geometry: [{sphere: {radius: 1}, material: {virtual: ""}}]}\n' +
      '- entity: {name: e, primary: 1, children: [*t]}\n';
    const h = await open(host(), { yaml: { path: 'a.yaml', text } });
    const at = (line: number, column?: number) => {
      let id: string | null = null;
      act(() => void (id = h.selectAt(line, column)));
      return id;
    };
    expect([at(9, 10), at(9, 5), at(8, 3)]).toEqual(['0/sun', '0/sun', '0/sun']);
    // A template is selected where it is written, not where an alias uses it.
    expect(at(10, 53)).toBe('1/template/geometry/0');
    const broken = text.replace('dni: abc', 'dni: [1');
    await act(() => h.setYaml({ path: 'a.yaml', text: broken }));
    expect(at(8, 3)).toBe('0/sun');
  });

  it("lists the host's messages until the text changes", async () => {
    const onDiagnostics = vi.fn();
    const onSelect = vi.fn();
    const el = host();
    const yaml = { path: 'a.yaml', text: SCENE };
    const h = await open(el, { yaml, onDiagnostics, onSelect });
    onDiagnostics.mockClear();
    const listed = () => [...el.querySelectorAll('.sg-diag')].map((li) => li.textContent);
    // solstice-web's error objects, extra fields included.
    const error = { file: 'a.yaml', line: 2, column: 14, message: 'invalid dni', by: [] };
    const send = () =>
      act(() => h.setDiagnostics([error, { message: 'no place', severity: 'warning' }]));
    send();
    expect(listed()).toEqual([
      'Solstice error line 2:14 — invalid dni',
      'Solstice warning — no place',
    ]);
    expect(el.textContent).toContain('1 error, 1 warning');
    // Not sent back to the host.
    expect(onDiagnostics).not.toHaveBeenCalled();
    // A click selects the node; a message without a place has no button.
    expect(within(el).getAllByTitle('Select the item')).toHaveLength(1);
    fireEvent.click(within(el).getByRole('button', { name: 'line 2:14' }));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: '1/sun' }));
    // Whatever text is selected (review #88), except when copying the message.
    const place = within(el).getByRole('button', { name: 'line 2:14' });
    const line = place.closest('li') as HTMLElement;
    const revealed = (selected: Node, click: HTMLElement) => {
      act(() => h.select(null));
      window.getSelection()?.selectAllChildren(selected);
      expect(window.getSelection()?.isCollapsed).toBe(false);
      fireEvent.click(click);
      window.getSelection()?.removeAllRanges();
      return onSelect.mock.lastCall?.[0].id === '1/sun';
    };
    const tree = el.querySelector('.sg-tree') as HTMLElement;
    expect(revealed(tree, place)).toBe(true);
    expect(revealed(tree, line)).toBe(true);
    expect(revealed(line, place)).toBe(true);
    expect(revealed(line, line)).toBe(false);
    // The project's other files do not change the text.
    await act(() => h.setAssets({ 'b.stl': STL }));
    expect(listed()).toHaveLength(2);

    act(() => h.setDiagnostics([]));
    expect(listed()).toEqual([]);
    send();
    act(() => h.select('0/entity/geometry/0'));
    fireEvent.change(within(el).getByLabelText('size x'), { target: { value: '2' } });
    expect(listed()).toEqual([]);
    send();
    fireEvent.click(within(el).getByRole('button', { name: 'Undo' }));
    expect(listed()).toEqual([]);
    send();
    await act(() => h.setYaml(yaml));
    expect(listed()).toEqual([]);
  });

  it('shows the text panes of a compact editor for a node revealed there', async () => {
    // jsdom has no layout: a compact container, on its 3D view.
    const el = host();
    const h = await open(el, { yaml: { path: 'a.yaml', text: SCENE } });
    const pressed = () =>
      within(el).getByRole('button', { name: 'Text' }).getAttribute('aria-pressed');
    expect(pressed()).toBe('false');
    act(() => void h.selectAt(99));
    act(() => h.select('9/none'));
    expect(pressed()).toBe('false');
    act(() => void h.selectAt(2));
    expect(pressed()).toBe('true');
  });

  it('reports edits, not loads, through onChange', async () => {
    const onChange = vi.fn();
    const el = host();
    const h = await open(el, { yaml: { path: 'a.yaml', text: SCENE }, onChange });
    await act(() => h.setYaml({ path: 'a.yaml', text: SCENE.replace('box', 'cube') }));
    expect(onChange).not.toHaveBeenCalled();
    // A form edit: the cuboid's size x.
    act(() => h.select('0/entity/geometry/0'));
    const sizeX = within(el).getByLabelText('size x');
    fireEvent.change(sizeX, { target: { value: '2' } });
    const text = SCENE.replace('box', 'cube').replace('[1, 1, 1]', '[2, 1, 1]');
    const at = text.indexOf('[2, 1, 1]') + 1;
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      path: 'a.yaml',
      text,
      patches: [{ start: at, end: at + 1, insert: '2' }],
    });
    fireEvent.keyDown(sizeX, { key: 'z', ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(h.getText()).toBe(SCENE.replace('box', 'cube'));
  });

  it('reports an edit made while STL files are still loading', async () => {
    // The STL is read only once `release` is called: the load stays pending.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = new Blob([STL]);
    const read = slow.arrayBuffer.bind(slow);
    slow.arrayBuffer = () => gate.then(read);
    const text =
      '- entity: {name: box, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}}]}\n' +
      '- entity: {name: m, primary: 0, geometry: [{stl: {path: t.stl}}]}\n';
    const onChange = vi.fn();
    const el = host();
    const h = mount(el, { yaml: { path: 's.yaml', text }, assets: { 't.stl': slow }, onChange });
    handles.push(h);
    await act(async () => {
      await vi.waitFor(() => expect(h.getText()).toBe(text));
    });
    act(() => h.select('0/entity/geometry/0'));
    fireEvent.change(within(el).getByLabelText('size x'), { target: { value: '2' } });
    expect(h.getText()).toContain('[2, 1, 1]');
    expect(onChange).toHaveBeenCalledTimes(1);
    release();
    await act(() => h.ready);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ text: h.getText() });
  });

  it('selects by usage path and reports it', async () => {
    const onSelect = vi.fn();
    const h = await open(host(), { yaml: { path: 'a.yaml', text: SCENE }, onSelect });
    act(() => h.select('0/entity'));
    expect(onSelect).toHaveBeenLastCalledWith({ id: '0/entity', kind: 'entity', name: 'box' });
    act(() => h.select(null));
    expect(onSelect).toHaveBeenLastCalledWith({ id: null });
  });

  it('reports diagnostics when they change', async () => {
    const onDiagnostics = vi.fn();
    const h = await open(host(), {
      yaml: { path: 'a.yaml', text: SCENE.replace('{size: [1, 1, 1]}', '{}') },
      onDiagnostics,
    });
    expect(onDiagnostics).toHaveBeenCalledTimes(1);
    expect(onDiagnostics.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ severity: 'error', spec: 'cuboid' }),
    ]);
    await act(() => h.setYaml({ path: 'a.yaml', text: SCENE }));
    expect(onDiagnostics).toHaveBeenLastCalledWith([]);
  });

  it('resolves STL files from the assets, and from new assets', async () => {
    const yaml =
      '- sun: {dni: 1000}\n' +
      '- entity: {name: m, primary: 0, geometry: [{stl: {path: mesh.stl}, material: {virtual: ""}}]}\n';
    const onDiagnostics = vi.fn();
    const h = await open(host(), { yaml: { path: 'p/s.yaml', text: yaml }, onDiagnostics });
    expect(onDiagnostics).toHaveBeenLastCalledWith([
      expect.objectContaining({ message: expect.stringMatching(/STL not found/) }),
    ]);
    await act(() => h.setAssets({ 'p/mesh.stl': STL }));
    expect(onDiagnostics).toHaveBeenLastCalledWith([]);
    expect(h.getText()).toBe(yaml);
  });

  it('resolves from the given run folder, kept across setYaml', async () => {
    const assets = { 'meshes/m.stl': STL };
    const yaml =
      '- sun: {dni: 1000}\n' +
      '- entity: {name: m, primary: 0, geometry: [{stl: {path: meshes/m.stl}, material: {virtual: ""}}]}\n';
    const onDiagnostics = vi.fn();
    const h = await open(host(), {
      yaml: { path: 'scenes/a.yaml', text: yaml },
      assets,
      runDir: '',
      onDiagnostics,
    });
    expect(onDiagnostics.mock.calls.flat()).toEqual([]);
    await act(() => h.setYaml({ path: 'scenes/deep/b.yaml', text: yaml }));
    expect(onDiagnostics.mock.calls.flat()).toEqual([]);
  });

  it('shows only the panes asked for', async () => {
    const text = { path: 'a.yaml', text: SCENE };
    const all = host();
    await open(all, { yaml: text });
    expect(
      within(all)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Properties', 'YAML']);
    expect(all.querySelector('.sg-viewport')).not.toBeNull();
    expect(within(all).getByRole('group', { name: 'Panes' })).toBeDefined();

    // A host with its own YAML editor and no 3D view.
    const host2 = host();
    await open(host2, { yaml: text, panes: { yaml: false, view3d: false } });
    expect(within(host2).queryAllByRole('tab')).toHaveLength(0);
    expect(host2.querySelector('.sg-viewport')).toBeNull();
    expect(within(host2).queryByRole('group', { name: 'Panes' })).toBeNull();
    expect(host2.querySelector('.sg-tree')).not.toBeNull();
    expect(host2.querySelector('.sg-app')?.className).toContain('sg-app--focus-text');

    // The 3D view alone.
    const view = host();
    await open(view, { yaml: text, panes: { tree: false, properties: false, yaml: false } });
    expect(view.querySelector('.sg-panel')).toBeNull();
    expect(view.querySelector('.sg-viewport')).not.toBeNull();
    expect(view.querySelector('.sg-app')?.className).toContain('sg-app--focus-3d');
  });

  // spec: solstice-format.md#sun — the host sets `solstice -D` (solstice-web).
  it('takes the sun direction from the host and reports changes', async () => {
    const onSunChange = vi.fn();
    const onDiagnostics = vi.fn();
    const text =
      '- sun: {dni: 1}\n- entity: {name: h, x_pivot: {target: {direction: [0, 1, 1]}}}\n';
    // The sun control is in the 3D view (mocked here): see the e2e tests.
    const h = await open(host(), {
      yaml: { path: 'p.yaml', text },
      sun: { azimuth: 90, elevation: 45 },
      onSunChange,
      onDiagnostics,
    });
    expect(h.getSun()).toEqual({ azimuth: 90, elevation: 45 });
    act(() => h.setSun({ azimuth: 0, elevation: 10 }));
    expect(onSunChange).toHaveBeenLastCalledWith({ azimuth: 0, elevation: 10 });
    act(() => h.setSun(null));
    expect(onSunChange).toHaveBeenLastCalledWith(null);
    expect(onDiagnostics.mock.lastCall?.[0].map((d: { message: string }) => d.message)).toContain(
      '1 pivot(s) shown in their rest orientation: set the sun direction to orient them.',
    );
    expect(() => h.setSun({ azimuth: 360, elevation: 10 })).toThrow(
      new RangeError('sun: azimuth must be in [0, 360[ degrees'),
    );
    expect(() => mount(host(), { sun: { azimuth: 0, elevation: -1 } })).toThrow(RangeError);
    expect(h.getSun()).toBeNull();
  });

  describe('theme', () => {
    /** A system set to day or night, that can be switched. */
    const system = (light: boolean) => {
      const query = Object.assign(new EventTarget(), { matches: light });
      vi.stubGlobal('matchMedia', () => query);
      return (next: boolean) => {
        query.matches = next;
        query.dispatchEvent(new Event('change'));
      };
    };
    const shown = (el: HTMLElement) =>
      el.querySelector('.solstice-gui')?.getAttribute('data-sg-theme');
    afterEach(() => vi.stubGlobal('matchMedia', undefined));

    it('stays dark without a word from the host, whatever the system', async () => {
      system(true);
      const el = host();
      await open(el);
      expect(shown(el)).toBe('dark');
      expect(el.querySelector('[aria-label="Theme"]')).toBeNull();
    });

    it('follows the system only when asked, also as it changes', async () => {
      const set = system(false);
      const el = host();
      const onThemeChange = vi.fn();
      const h = await open(el, { theme: 'system', onThemeChange });
      expect(shown(el)).toBe('dark');
      act(() => set(true));
      expect(shown(el)).toBe('light');
      expect(onThemeChange).not.toHaveBeenCalled(); // the choice is the same
      act(() => h.setTheme('dark'));
      expect(shown(el)).toBe('dark');
      expect(onThemeChange.mock.calls).toEqual([['dark']]);
    });

    it('changes one editor, from the host or its menu, and refuses other names', async () => {
      const [a, b] = [host(), host()];
      const onThemeChange = vi.fn();
      const h = await open(a, { theme: 'light', toolbar: { theme: true }, onThemeChange });
      await open(b);
      expect([shown(a), shown(b)]).toEqual(['light', 'dark']);
      fireEvent.change(within(a).getByLabelText('Theme'), { target: { value: 'dark' } });
      expect(shown(a)).toBe('dark');
      expect(onThemeChange).toHaveBeenLastCalledWith('dark');
      expect(() => h.setTheme('day' as 'dark')).toThrow(RangeError);
      expect(() => mount(host(), { theme: 'day' as 'dark' })).toThrow(RangeError);
    });
  });

  it('keeps two editors independent and leaves nothing on unmount', async () => {
    const a = host();
    const b = host();
    const ha = await open(a, { yaml: { path: 'a.yaml', text: SCENE } });
    const hb = await open(b, { yaml: { path: 'b.yaml', text: SCENE.replace('box', 'other') } });
    expect(a.textContent).toContain('box');
    expect(b.textContent).toContain('other');
    act(() => ha.unmount());
    expect(a.innerHTML).toBe('');
    expect(hb.getText()).toContain('other');
    act(() => ha.select('0/entity')); // no-op after unmount
  });
});

// ADR 0008. jsdom, like Firefox and Safari, has no showDirectoryPicker.
describe('Save', () => {
  const yaml = { path: 'a.yaml', text: SCENE };
  const save = (el: HTMLElement) => within(el).queryByRole('button', { name: 'Save' });

  it('is disabled and says why where the browser cannot write files', async () => {
    const el = host();
    await open(el, { yaml, toolbar: ALL_BUTTONS });
    expect(save(el)).toHaveProperty('disabled', true);
    expect(save(el)?.title).toContain('This browser cannot write files');
  });

  it('is not shown in an embedded editor, whose host owns the files', async () => {
    const el = host();
    await open(el, { yaml });
    expect(save(el)).toBeNull();
  });
});
