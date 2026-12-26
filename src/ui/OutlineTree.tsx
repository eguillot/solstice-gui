import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { AddEntityMenu, AddSharedMenu } from './AddMenu';
import type { OutlineKind, OutlineNode } from '../model/outline';
import { searchTree } from '../model/treeSearch';
import {
  groupByKind,
  instancesOf,
  isOpen,
  setAllOpen,
  setInstancesOpen,
  setOpen,
} from '../model/treeView';

const ICONS: Record<OutlineKind, string> = {
  sun: '☀',
  atmosphere: '≈',
  entity: '▣',
  template: '⧉',
  geometry: '△',
  object: '◆',
  material: '◐',
  medium: '◌',
  spectrum: '∿',
  pivot: '⟳',
  anchor: '⚓',
  unknown: '?',
};

/** An alias (`*mirror`): a button to the node it stands for, when the tree shows it. */
function AliasTag({ alias, definition }: { alias: string; definition?: string }) {
  const reveal = useAppStore((s) => s.reveal);
  if (definition === undefined) return <span className="sg-tag sg-tag--alias">*{alias}</span>;
  return (
    <button
      type="button"
      className="sg-tag sg-tag--alias"
      title={`Go to the definition of ${alias}`}
      onClick={(e) => {
        // Neither selects this node nor toggles it.
        e.preventDefault();
        e.stopPropagation();
        reveal(definition);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      *{alias}
    </button>
  );
}

function Item({ node }: { node: OutlineNode }) {
  const selected = useAppStore((s) => s.selection === node.id);
  // Revealed again while selected, it may have been scrolled away.
  const revealTick = useAppStore((s) => (s.selection === node.id ? s.revealTick : 0));
  const reveal = useAppStore((s) => s.reveal);
  const open = useAppStore((s) => isOpen(s.tree, node));
  const store = useAppStoreApi();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, revealTick]);
  const { anchor, definition, material, viaAlias } = node;
  const label = (
    <span
      ref={ref}
      className={`sg-tree__label${selected ? ' sg-tree__label--selected' : ''}`}
      onClick={(e) => {
        e.preventDefault();
        reveal(node.id);
      }}
      onDoubleClick={definition === undefined ? undefined : () => reveal(definition)}
      title={definition === undefined ? undefined : 'Double-click: go to the definition'}
      data-kind={node.kind}
    >
      <span className="sg-tree__icon" aria-hidden>
        {ICONS[node.kind]}
      </span>
      {node.label}
      {viaAlias && (
        <AliasTag alias={viaAlias} {...(definition === undefined ? {} : { definition })} />
      )}
      {/* The usage count belongs to the definition. */}
      {anchor && !viaAlias && (
        <span className="sg-tag" title={`&${anchor.name}: ${anchor.usages} alias usage(s)`}>
          {anchor.name === node.label ? '' : `&${anchor.name} `}×{anchor.usages}
        </span>
      )}
      {material && <AliasTag {...material} />}
      {node.detail && <span className="sg-tree__detail">{node.detail}</span>}
    </span>
  );

  if (node.children.length === 0) return <li className="sg-tree__leaf">{label}</li>;
  return (
    <li>
      <details open={open}>
        <summary
          onClick={(e) => {
            // The label selects (default prevented); the rest of the line toggles.
            if (e.defaultPrevented) return;
            e.preventDefault();
            store.getState().setTree(setOpen(store.getState().tree, node.id, !open));
          }}
        >
          {label}
        </summary>
        {open && (
          <ul>
            {node.children.map((c) => (
              <Item key={c.id} node={c} />
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

/** Finds nodes by name, those under closed lines included. `nodes`: in the order shown. */
function FindInTree({ nodes }: { nodes: readonly OutlineNode[] }) {
  const [query, setQuery] = useState('');
  const selection = useAppStore((s) => s.selection);
  const reveal = useAppStore((s) => s.reveal);
  const search = useMemo(() => searchTree(nodes, query), [nodes, query]);
  const go = (back: boolean) => {
    const id = search.next(selection, back);
    if (id !== undefined) reveal(id);
  };
  const rank = search.rankOf(selection);
  const none = search.count === 0;
  return (
    <div className="sg-tree-find" role="search" aria-label="Scene tree">
      <input
        type="search"
        value={query}
        placeholder="Find by name"
        aria-label="Find by name"
        title="Enter: next, Shift+Enter: previous, Escape: clear"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') go(e.shiftKey);
          else if (e.key === 'Escape' && query !== '') setQuery('');
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <span className="sg-tree-find__count" role="status">
        {query.trim() === ''
          ? ''
          : none
            ? 'Not found'
            : `${rank === undefined ? '' : `${rank} of `}${search.count}`}
      </span>
      <button type="button" aria-label="Previous match" disabled={none} onClick={() => go(true)}>
        ↑
      </button>
      <button type="button" aria-label="Next match" disabled={none} onClick={() => go(false)}>
        ↓
      </button>
    </div>
  );
}

const items = (nodes: readonly OutlineNode[]) => nodes.map((n) => <Item key={n.id} node={n} />);

/** The scene's items, in the file's order or by kind, with what opens and closes them. */
export function OutlineTree({ nodes }: { nodes: readonly OutlineNode[] }) {
  const tree = useAppStore((s) => s.tree);
  const setTree = useAppStore((s) => s.setTree);
  const syntaxErrors = useAppStore((s) => (s.file?.yaml.doc.errors.length ?? 0) > 0);
  const locked = syntaxErrors ? 'Fix the YAML syntax errors first' : undefined;
  const instances = instancesOf(nodes);
  const closed = instances.some((n) => !isOpen(tree, n));
  const groups = useMemo(() => (tree.grouped ? groupByKind(nodes) : null), [tree.grouped, nodes]);
  const shown = useMemo(() => groups?.flatMap((g) => g.nodes) ?? nodes, [groups, nodes]);
  return (
    <>
      <FindInTree nodes={shown} />
      <div className="sg-tree-tools" role="group" aria-label="Tree">
        <button type="button" onClick={() => setTree(setAllOpen(tree, true))}>
          Expand all
        </button>
        <button type="button" onClick={() => setTree(setAllOpen(tree, false))}>
          Collapse all
        </button>
        {instances.length > 0 && (
          <button
            type="button"
            title="Instances repeat the content of their template"
            onClick={() => setTree(setInstancesOpen(tree, nodes, closed))}
          >
            {closed ? 'Expand instances' : 'Collapse instances'}
          </button>
        )}
        <label title="Off: the order of the file">
          <input
            type="checkbox"
            checked={tree.grouped}
            onChange={(e) => setTree({ ...tree, grouped: e.target.checked })}
          />{' '}
          Group by kind
        </label>
        <AddEntityMenu locked={locked} />
        <AddSharedMenu locked={locked} />
      </div>
      {groups ? (
        groups.map((g) => (
          <section key={g.title} className="sg-tree-group" aria-label={g.title}>
            <h3>{g.title}</h3>
            <ul className="sg-tree">{items(g.nodes)}</ul>
          </section>
        ))
      ) : (
        <ul className="sg-tree">{items(nodes)}</ul>
      )}
    </>
  );
}
