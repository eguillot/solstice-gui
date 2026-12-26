// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppStore, type AppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { useAppStore } from '../src/app/storeContext';
import type { OutlineNode } from '../src/model/outline';
import { groupByKind } from '../src/model/treeView';
import { searchTree } from '../src/model/treeSearch';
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

describe('find by name', () => {
  const field = () => screen.getByRole('searchbox', { name: 'Find by name' });
  const type = (value: string) => fireEvent.change(field(), { target: { value } });
  const enter = (shiftKey = false) => fireEvent.keyDown(field(), { key: 'Enter', shiftKey });
  const count = () => document.querySelector('.sg-tree-find__count')?.textContent;
  const selected = () => document.querySelector('.sg-tree__label--selected');

  it('goes through the nodes found, opens the lines above them, and starts again', async () => {
    const store = await open();
    type('REFLECTOR');
    expect(count()).toBe('3');
    expect(lines('reflector')).toHaveLength(1);
    const seen = [1, 2, 3].map((rank) => {
      enter();
      expect(count()).toBe(`${rank} of 3`);
      expect(selected()?.textContent).toContain('reflector');
      return store.getState().selection;
    });
    expect(new Set(seen).size).toBe(3);
    expect(lines('reflector')).toHaveLength(3);
    enter();
    expect(store.getState().selection).toBe(seen[0]);
    enter(true);
    expect(store.getState().selection).toBe(seen[2]);
  });

  it('starts from the selected line, found or not', async () => {
    const store = await open();
    type('reflector');
    enter();
    const first = store.getState().selection;
    fireEvent.click(line('tower'));
    expect(count()).toBe('3');
    press('Previous match');
    expect(store.getState().selection).not.toBe(first);
    expect(count()).toMatch(/of 3$/);
  });

  it('says when nothing is found, and Escape clears', async () => {
    const store = await open();
    type('nowhere');
    expect(count()).toBe('Not found');
    enter();
    expect(store.getState().selection).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next match' }).disabled).toBe(
      true,
    );
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(count()).toBe('');
  });

  it('follows the order shown', async () => {
    const { file } = (await open()).getState();
    const nodes = file?.outline ?? [];
    const grouped = groupByKind(nodes).flatMap((g) => g.nodes);
    // The template's name and its anchor both match: found once.
    expect(searchTree(nodes, 'heliostat').count).toBe(searchTree(grouped, ' heliostat ').count);
    expect(searchTree(nodes, '  ').count).toBe(0);
    const last = searchTree(grouped, 'r').next(null, true);
    expect(last).toMatch(new RegExp(`^${grouped.at(-1)?.id}`));
  });
});
