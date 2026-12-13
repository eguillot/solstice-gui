import { useMemo, useState } from 'react';
import { allDiagnostics } from '../app/store';
import { useAppStore } from '../app/storeContext';
import { summary } from './diagnostics';

const SPEC_URL = 'https://github.com/eguillot/solstice-gui/blob/main/docs/solstice-format.md';

/**
 * Diagnostics list, collapsible to a one-line summary. Collapsed by default on
 * a compact layout, where an open list would cover much of the 3D view.
 */
export function DiagnosticsBar({ compact = false }: { compact?: boolean }) {
  const file = useAppStore((s) => s.file);
  const diagnostics = useMemo(() => (file ? allDiagnostics(file) : []), [file]);
  const [expanded, setExpanded] = useState<boolean | undefined>(undefined);
  const open = expanded ?? !compact;
  if (!file) return <footer className="sg-diagnostics sg-diagnostics--ok">No file loaded.</footer>;
  if (diagnostics.length === 0)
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
        <summary className="sg-diagnostics__summary">{summary(diagnostics)}</summary>
        <ul>
          {diagnostics.map((d, i) => (
            <li key={i} className={`sg-diag sg-diag--${d.severity}`}>
              <strong>{d.severity}</strong>
              {d.line !== undefined && ` line ${d.line}:${d.col ?? 0}`} — {d.message}
              {d.spec && (
                <>
                  {' '}
                  <a href={`${SPEC_URL}#${d.spec}`} target="_blank" rel="noreferrer">
                    spec
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      </details>
    </footer>
  );
}
