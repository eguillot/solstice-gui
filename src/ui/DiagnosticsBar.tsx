import { useAppStore } from '../app/store';

export function DiagnosticsBar() {
  const diagnostics = useAppStore((s) => s.file?.yaml.diagnostics);
  if (!diagnostics || diagnostics.length === 0) {
    return <footer className="diagnostics diagnostics--ok">No YAML problems.</footer>;
  }
  return (
    <footer className="diagnostics">
      <ul>
        {diagnostics.map((d, i) => (
          <li key={i} className={`diag diag--${d.severity}`}>
            <strong>{d.severity}</strong>
            {d.line !== undefined && ` line ${d.line}:${d.col ?? 0}`} — {d.message}
          </li>
        ))}
      </ul>
    </footer>
  );
}
