import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { AddEntityMenu, AddSharedMenu } from './AddMenu';
import type { OutlineKind, OutlineNode } from '../model/outline';
import { rowsToDraw, treeRows, type TreeRow } from '../model/treeRows';
import { addsTo } from '../scene/pick';
import { searchTree } from '../model/treeSearch';
import {
  groupByKind,
  instancesOf,
  isOpen,
  setAllOpen,
  setInstancesOpen,
  setOpen,
  type TreeView,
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

/** Over a line cut short, the tooltip gives its whole text. */
function showWhole(e: PointerEvent<HTMLElement>, hint: string) {
  const el = e.currentTarget;
  const cut = [el, ...el.children].some((c) => c.scrollWidth > c.clientWidth);
  const text = [...el.childNodes].slice(1).map((c) => c.textContent); // after the icon
  el.title = [cut && text.join(' '), hint].filter(Boolean).join('\n');
}

/** The line `index` of a list; `Rows` says which ones are drawn. */
const Item = memo(function Item({ row, index }: { row: TreeRow; index: number }) {
  const { node, level, open } = row;
  const selected = useAppStore((s) => s.selection === node.id);
  const grouped = useAppStore((s) => s.group.has(node.id));
  // Revealed again while selected, it may have been scrolled away.
  const revealTick = useAppStore((s) => (s.selection === node.id ? s.revealTick : 0));
  const reveal = useAppStore((s) => s.reveal);
  const store = useAppStoreApi();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, revealTick]);
  const { anchor, definition, material, viaAlias } = node;
  const label = (
    <span
      ref={ref}
      className={`sg-tree__label${selected || grouped ? ' sg-tree__label--selected' : ''}`}
      onClick={(e) => {
        e.preventDefault();
        const { picking, toggle } = store.getState();
        if (picking || addsTo(e)) toggle(node.id);
        else reveal(node.id);
      }}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault(); // would select the text up to here
      }}
      onDoubleClick={definition === undefined ? undefined : () => reveal(definition)}
      onPointerEnter={(e) =>
        showWhole(e, definition === undefined ? '' : 'Double-click: go to the definition')
      }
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

  return (
    <li
      className={open === undefined ? 'sg-tree__leaf' : undefined}
      style={{ '--sg-row': index, '--sg-level': level - 1 } as CSSProperties}
      data-id={node.id}
      aria-level={level}
      aria-posinset={row.rank}
      aria-setsize={row.siblings}
    >
      {open === undefined ? (
        label
      ) : (
        // Its content is the lines below, in the same list.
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
        </details>
      )}
    </li>
  );
});

/** Lines drawn above and below those in view, and before the panel is measured. */
const MARGIN = 20;
const UNMEASURED = { first: 0, end: 60 };

/** The lines of `list` in view in the panel that scrolls, with a margin. */
function linesInView(list: HTMLElement, panel: HTMLElement, count: number) {
  const { top, height } = list.getBoundingClientRect();
  if (height === 0) return UNMEASURED; // hidden
  const line = height / count;
  const above = (panel.getBoundingClientRect().top - top) / line;
  // By steps, not to draw again at each line.
  const step = (n: number) => Math.floor(n / 10) * 10;
  return {
    first: step(above - MARGIN),
    end: step(above + panel.clientHeight / line + MARGIN) + 10,
  };
}

/**
 * A list of lines, of which only those in view are in the page: a large field
 * has tens of thousands. All have the same height, set in app.css.
 */
function Rows({ nodes, view }: { nodes: readonly OutlineNode[]; view: TreeView }) {
  const rows = useMemo(() => treeRows(nodes, view), [nodes, view]);
  const places = useMemo(() => new Map(rows.map((r, i) => [r.node.id, i])), [rows]);
  const selection = useAppStore((s) => s.selection);
  const [focused, setFocused] = useState<string | null>(null);
  const [range, setRange] = useState(UNMEASURED);
  const ref = useRef<HTMLUListElement>(null);

  const measure = useRef(() => {});
  useLayoutEffect(() => {
    measure.current = () => {
      const panel = ref.current?.closest<HTMLElement>('.sg-panel');
      if (!ref.current || !panel) return;
      const next = linesInView(ref.current, panel, rows.length);
      setRange((r) => (r.first === next.first && r.end === next.end ? r : next));
    };
    // Lines opened or closed, here or in a list above.
    measure.current();
  });
  useEffect(() => {
    const panel = ref.current?.closest('.sg-panel');
    if (!panel) return;
    // Before the scrolled panel is painted, or it would show a blank.
    const onScroll = () => flushSync(() => measure.current());
    panel.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(panel);
    return () => {
      panel.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, []);

  const keep = [selection, focused].flatMap((id) => places.get(id ?? '') ?? []);
  return (
    <ul
      ref={ref}
      className="sg-tree"
      style={{ '--sg-rows': rows.length } as CSSProperties}
      onFocus={(e) => setFocused(e.target.closest('li')?.dataset.id ?? null)}
      onBlur={() => setFocused(null)}
    >
      {rowsToDraw(rows, range, keep).map((i) => {
        const row = rows[i];
        return row && <Item key={row.node.id} row={row} index={i} />;
      })}
    </ul>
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

/** The scene's items, in the file's order or by kind, with what opens and closes them. */
export function OutlineTree({ nodes }: { nodes: readonly OutlineNode[] }) {
  const tree = useAppStore((s) => s.tree);
  const setTree = useAppStore((s) => s.setTree);
  const several = useAppStore((s) => (s.file?.field?.list.length ?? 0) > 1);
  const picking = useAppStore((s) => s.picking);
  const setPicking = useAppStore((s) => s.setPicking);
  const syntaxErrors = useAppStore((s) => (s.file?.yaml.doc.errors.length ?? 0) > 0);
  const locked = syntaxErrors ? 'Fix the YAML syntax errors first' : undefined;
  const instances = useMemo(() => instancesOf(nodes), [nodes]);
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
        {several && (
          <label title="Each click adds a heliostat to the selection, or takes it out. Without it: Ctrl, Cmd or Shift + click">
            <input
              type="checkbox"
              checked={picking}
              onChange={(e) => setPicking(e.target.checked)}
            />{' '}
            Select several
          </label>
        )}
        <AddEntityMenu locked={locked} />
        <AddSharedMenu locked={locked} />
      </div>
      {groups ? (
        groups.map((g) => (
          <section key={g.title} className="sg-tree-group" aria-label={g.title}>
            <h3>{g.title}</h3>
            <Rows nodes={g.nodes} view={tree} />
          </section>
        ))
      ) : (
        <Rows nodes={nodes} view={tree} />
      )}
    </>
  );
}
