import { useMemo, useState } from 'react';
import { allDiagnostics } from '../app/store';
import { useAppStore } from '../app/storeContext';
import type { Diagnostic } from '../yaml/types';
import { summary } from './diagnostics';
import { useSpecLink } from './spec';
import { nodeAt } from './yamlSync';

/** One message; when a node is written at its place, a click selects it. */
function Item({
  diagnostic: d,
  fromHost,
  node,
}: {
  diagnostic: Diagnostic;
  fromHost: boolean;
  node: string | undefined;
}) {
  const reveal = useAppStore((s) => s.reveal);
  const specLink = useSpecLink();
  const place = d.line === undefined ? '' : ` line ${d.line}${d.col ? `:${d.col}` : ''}`;
  return (
    <li
      className={`sg-diag sg-diag--${d.severity}${node === undefined ? '' : ' sg-diag__target'}`}
      // The whole line for the mouse, its button for the keyboard. Not on the
      // link, nor when the click ends a selection of the line's own text.
      onClick={(e) => {
        const target = e.target as Element;
        if (node === undefined || target.closest('a')) return;
        const text = window.getSelection();
        const selecting = text?.isCollapsed === false && e.currentTarget.contains(text.anchorNode);
        if (target.closest('button') || !selecting) reveal(node);
      }}
    >
      {fromHost && <span className="sg-tag">Solstice</span>} <strong>{d.severity}</strong>
      {node === undefined ? (
        place
      ) : (
        <>
          {' '}
          <button type="button" className="sg-diag__place" title="Select the item">
            {place.trim()}
          </button>
        </>
      )}{' '}
      — {d.message}
      {d.spec && (
        <>
          {' '}
          <a href={specLink(d.spec)} target="_blank" rel="noreferrer">
            spec
          </a>
        </>
      )}
    </li>
  );
}

/**
 * Diagnostics list, the host's first (a Solstice run), collapsible to a
 * one-line summary. Collapsed by default on a compact layout, where an open
 * list would cover much of the 3D view.
 */
export function DiagnosticsBar({ compact = false }: { compact?: boolean }) {
  const file = useAppStore((s) => s.file);
  const fromHost = useAppStore((s) => s.hostDiagnostics);
  const items = useMemo(() => {
    if (!file) return [];
    return [...fromHost, ...allDiagnostics(file)].map((diagnostic, i) => ({
      diagnostic,
      fromHost: i < fromHost.length,
      node:
        diagnostic.range && diagnostic.line !== undefined
          ? nodeAt(file.outline, diagnostic.range[0])?.id
          : undefined,
    }));
  }, [file, fromHost]);
  const [expanded, setExpanded] = useState<boolean | undefined>(undefined);
  const open = expanded ?? !compact;
  if (!file) return <footer className="sg-diagnostics sg-diagnostics--ok">No file loaded.</footer>;
  if (items.length === 0)
    return <footer className="sg-diagnostics sg-diagnostics--ok">No problems.</footer>;
  return (
    <footer className="sg-diagnostics">
      <details
        open={open}
        onToggle={(e) => {
          const now = e.currentTarget.open;
          if (now !== open) setExpanded(now);
        }}
      >
        <summary className="sg-diagnostics__summary">
          {summary(items.map((i) => i.diagnostic))}
        </summary>
        <ul>
          {items.map((item, i) => (
            <Item key={i} {...item} />
          ))}
        </ul>
      </details>
    </footer>
  );
}
