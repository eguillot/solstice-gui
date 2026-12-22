import { pathTo, type OutlineKind, type OutlineNode } from './outline';

/** How the outline tree is shown. The nodes themselves come from `buildOutline`. */
export interface TreeView {
  /** Top-level items under a heading per kind, instead of the file's order. */
  grouped: boolean;
  /** Whether nodes are open, unless `overrides` says otherwise. */
  nodes: boolean;
  /** The same for template instances, whose content is their template's. */
  instances: boolean;
  /** Nodes opened or closed one by one, by outline id. */
  overrides: ReadonlyMap<string, boolean>;
}

export const DEFAULT_TREE_VIEW: TreeView = {
  grouped: false,
  nodes: true,
  instances: false,
  overrides: new Map(),
};

/** An entity reached through an alias, e.g. `children: [*heliostat]`. */
export const isInstance = (n: OutlineNode): boolean =>
  n.kind === 'entity' && n.viaAlias !== undefined;

export const isOpen = (view: TreeView, n: OutlineNode): boolean =>
  view.overrides.get(n.id) ?? (isInstance(n) ? view.instances : view.nodes);

export function setOpen(view: TreeView, id: string, open: boolean): TreeView {
  return { ...view, overrides: new Map(view.overrides).set(id, open) };
}

export function setAllOpen(view: TreeView, open: boolean): TreeView {
  return { ...view, nodes: open, instances: open, overrides: new Map() };
}

/** Every instance of `outline`, nested ones included. */
export function instancesOf(outline: readonly OutlineNode[]): OutlineNode[] {
  return outline.flatMap((n) => [...(isInstance(n) ? [n] : []), ...instancesOf(n.children)]);
}

/** Open or close every instance; the other nodes stay as they are. */
export function setInstancesOpen(
  view: TreeView,
  outline: readonly OutlineNode[],
  open: boolean,
): TreeView {
  const overrides = new Map(view.overrides);
  for (const n of instancesOf(outline)) overrides.delete(n.id);
  return { ...view, instances: open, overrides };
}

/** Open the nodes above `id`, so that it shows; the same view when it already does. */
export function openTo(view: TreeView, outline: readonly OutlineNode[], id: string): TreeView {
  const closed = (pathTo(outline, id) ?? []).slice(0, -1).filter((n) => !isOpen(view, n));
  return closed.reduce((v, n) => setOpen(v, n.id, true), view);
}

/** Headings of the grouped tree, in this order. */
const GROUPS: readonly [string, OutlineKind][] = [
  ['Sun', 'sun'],
  ['Atmosphere', 'atmosphere'],
  ['Materials', 'material'],
  ['Media', 'medium'],
  ['Spectra', 'spectrum'],
  ['Geometries', 'geometry'],
  ['Templates', 'template'],
  ['Entities', 'entity'],
];

/** The top-level items by kind, each once, in the file's order within a group. */
export function groupByKind(
  outline: readonly OutlineNode[],
): { title: string; nodes: OutlineNode[] }[] {
  const known = new Set(GROUPS.map(([, kind]) => kind));
  return [
    ...GROUPS.map(([title, kind]) => ({ title, nodes: outline.filter((n) => n.kind === kind) })),
    { title: 'Other', nodes: outline.filter((n) => !known.has(n.kind)) },
  ].filter((g) => g.nodes.length > 0);
}
