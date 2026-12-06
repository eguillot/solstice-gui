import { useMemo } from 'react';
import { allDiagnostics, useAppStore } from '../app/store';

const SPEC_URL = 'https://github.com/eguillot/solstice-gui/blob/main/docs/solstice-format.md';

export function DiagnosticsBar() {
  const file = useAppStore((s) => s.file);
  const diagnostics = useMemo(() => (file ? allDiagnostics(file) : []), [file]);
  if (!file) return <footer className="diagnostics diagnostics--ok">No file loaded.</footer>;
  if (diagnostics.length === 0)
    return <footer className="diagnostics diagnostics--ok">No problems.</footer>;
  return (
    <footer className="diagnostics">
      <ul>
        {diagnostics.map((d, i) => (
          <li key={i} className={`diag diag--${d.severity}`}>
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
    </footer>
  );
}
