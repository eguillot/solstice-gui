import { useRef } from 'react';
import { useAppStore } from '../app/store';
import { downloadText, readTextFile } from '../io/files';
import { exportYaml } from '../yaml/load';

export function Toolbar() {
  const inputRef = useRef<HTMLInputElement>(null);
  const file = useAppStore((s) => s.file);
  const openText = useAppStore((s) => s.openText);

  return (
    <header className="toolbar">
      <strong className="toolbar__title">Solstice GUI</strong>
      <button type="button" onClick={() => inputRef.current?.click()}>
        Open…
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".yaml,.yml"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) openText(f.name, await readTextFile(f));
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={!file}
        onClick={() => file && downloadText(file.name, exportYaml(file.yaml))}
        title="Download the YAML (identical to the original until edits exist)"
      >
        Export
      </button>
      <span className="toolbar__file">{file?.name ?? 'No file'}</span>
    </header>
  );
}
