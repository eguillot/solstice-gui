import { useEffect, useRef } from 'react';
import { useAppStore } from '../app/storeContext';
import type { OutlineKind, OutlineNode } from '../model/outline';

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

function Item({ node }: { node: OutlineNode }) {
  const selected = useAppStore((s) => s.selection === node.id);
  const select = useAppStore((s) => s.select);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const label = (
    <span
      ref={ref}
      className={`tree__label${selected ? ' tree__label--selected' : ''}`}
      onClick={(e) => {
        e.preventDefault();
        select(node.id);
      }}
      data-kind={node.kind}
    >
      <span className="tree__icon" aria-hidden>
        {ICONS[node.kind]}
      </span>
      {node.label}
      {node.anchor && (
        <span className="tag" title={`${node.anchor.usages} alias usage(s)`}>
          &amp;{node.anchor.name} ×{node.anchor.usages}
        </span>
      )}
      {node.viaAlias && <span className="tag tag--alias">*{node.viaAlias}</span>}
      {node.detail && <span className="tree__detail">{node.detail}</span>}
    </span>
  );

  if (node.children.length === 0) return <li className="tree__leaf">{label}</li>;
  return (
    <li>
      <details open>
        <summary>{label}</summary>
        <ul>
          {node.children.map((c) => (
            <Item key={c.id} node={c} />
          ))}
        </ul>
      </details>
    </li>
  );
}

export function OutlineTree({ nodes }: { nodes: readonly OutlineNode[] }) {
  return (
    <ul className="tree" role="tree">
      {nodes.map((n) => (
        <Item key={n.id} node={n} />
      ))}
    </ul>
  );
}
