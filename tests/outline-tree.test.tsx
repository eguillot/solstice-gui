// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppStore, type AppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { useAppStore } from '../src/app/storeContext';
import type { OutlineNode } from '../src/model/outline';
import { groupByKind } from '../src/model/treeView';
import { OutlineTree } from '../src/ui/OutlineTree';
import { readExample } from './helpers';

afterEach(cleanup);
Element.prototype.scrollIntoView = () => {};

const Tree = () => <OutlineTree nodes={useAppStore((s) => s.file)?.outline ?? []} />;

async function open(): Promise<AppStore> {
  const store = createAppStore();
  const blob = new Blob([readExample('heliostat-field.yaml')]);
  await store.getState().openFiles([{ path: 'a.yaml', blob }]);
  render(
    <StoreProvider store={store}>
      <Tree />
    </StoreProvider>,
  );
  return store;
}

/** Lines shown whose label is `text`. */
const lines = (text: string) =>
  [...document.querySelectorAll('.sg-tree__label')].filter((e) =>
    [...e.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent === text),
  );
const line = (text: string, i = 0): Element => {
  const found = lines(text)[i];
  if (!found) throw new Error(`no line ${text}`);
  return found;
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('expand and collapse (AUD-07)', () => {
  it('starts with the instances closed, and opens or closes them, or everything', async () => {
    await open();
    expect(lines('pivot')).toHaveLength(2);
    expect(lines('reflector')).toHaveLength(1);
    press('Expand instances');
    expect(lines('reflector')).toHaveLength(3);
    press('Collapse all');
    expect(lines('receiver')).toHaveLength(0);
    expect(lines('tower')).toHaveLength(1);
    press('Expand all');
    expect(lines('reflector')).toHaveLength(3);
    press('Collapse instances');
    expect(lines('reflector')).toHaveLength(1);
    expect(lines('receiver')).toHaveLength(1);
  });

  it('toggles one line by its summary, not by its label', async () => {
    const store = await open();
    fireEvent.click(line('tower'));
    expect(store.getState().selection).toBe('4/entity');
    expect(lines('receiver')).toHaveLength(1);
    fireEvent.click(line('tower').closest('summary') as Element);
    expect(lines('receiver')).toHaveLength(0);
  });

  it('opens down to a node selected elsewhere, and stays closed when closed by hand', async () => {
    const store = await open();
    act(() => store.getState().select('6/entity/children/0/children/0'));
    expect(lines('reflector')).toHaveLength(2);
    fireEvent.click(line('H1').closest('summary') as Element);
    expect(lines('reflector')).toHaveLength(1);
  });

  it('keeps a node closed by hand when an edit above shifts the ids', async () => {
    const store = await open();
    fireEvent.click(line('tower').closest('summary') as Element);
    const at = store.getState().file?.yaml.text.indexOf('- material: &mirror') ?? -1;
    act(() =>
      store
        .getState()
        .edit([{ start: at, end: at, insert: '- material: {virtual: }\n' }], { label: 'add' }),
    );
    expect([...store.getState().tree.overrides]).toEqual([['5/entity', false]]);
    expect(lines('receiver')).toHaveLength(0);
  });
});

describe('definitions (AUD-08)', () => {
  it('goes to the template on a double-click on an instance', async () => {
    const store = await open();
    fireEvent.doubleClick(line('pivot', 1));
    expect(store.getState().selection).toBe('5/template');
  });

  it('goes to the material from the tag of an object, without selecting it', async () => {
    const store = await open();
    const tag = screen.getAllByRole('button', { name: '*mirror' })[0];
    fireEvent.click(tag as Element);
    expect(store.getState().selection).toBe('1/material');
    expect(store.getState().revealTick).toBe(1);
  });
});

describe('group by kind (AUD-06)', () => {
  it('lists each item once, by kind, and keeps the choice for the next file', async () => {
    const store = await open();
    expect(screen.queryByRole('heading')).toBeNull();
    fireEvent.click(screen.getByLabelText('Group by kind'));
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Sun',
      'Materials',
      'Geometries',
      'Templates',
      'Entities',
    ]);
    const outline = store.getState().file?.outline ?? [];
    const grouped = groupByKind(outline).flatMap((g) => g.nodes.map((n) => n.id));
    expect([...grouped].sort()).toEqual(outline.map((n) => n.id));
    const blob = new Blob(['- sun: {dni: 1}\n']);
    await act(() => store.getState().openFiles([{ path: 'b.yaml', blob }]));
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('keeps items of unknown kind, last', () => {
    const node = (id: string, kind: OutlineNode['kind']): OutlineNode => ({
      id,
      kind,
      label: id,
      children: [],
    });
    const groups = groupByKind([node('0', 'unknown'), node('1', 'entity'), node('2', 'medium')]);
    expect(groups.map((g) => g.title)).toEqual(['Media', 'Entities', 'Other']);
  });
});
