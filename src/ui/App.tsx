import { lazy, Suspense, useCallback, useState, type DragEvent } from 'react';
import { useAppStore } from '../app/store';
import { isYamlFile, readTextFile } from '../io/files';
import { DiagnosticsBar } from './DiagnosticsBar';
import { OutlineTree } from './OutlineTree';
import { PropertiesPanel } from './PropertiesPanel';
import { Toolbar } from './Toolbar';

// three.js is the bulk of the bundle: load it after the UI shell.
const Viewport = lazy(() => import('./Viewport').then((m) => ({ default: m.Viewport })));

export function App() {
  const openText = useAppStore((s) => s.openText);
  const file = useAppStore((s) => s.file);
  const [dragging, setDragging] = useState(false);

  const onDrop = useCallback(
    async (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const dropped = Array.from(e.dataTransfer.files).find((f) => isYamlFile(f.name));
      if (dropped) openText(dropped.name, await readTextFile(dropped));
    },
    [openText],
  );

  return (
    <div
      className={`app${dragging ? ' app--dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <Toolbar />
      <aside className="panel panel--left">
        <h2>Scene</h2>
        {file ? (
          <OutlineTree nodes={file.outline} />
        ) : (
          <p className="hint">Open or drop a Solstice .yaml file.</p>
        )}
      </aside>
      <main className="viewport">
        <Suspense fallback={<p className="hint">Loading 3D view…</p>}>
          <Viewport />
        </Suspense>
      </main>
      <aside className="panel panel--right">
        <h2>Properties</h2>
        <PropertiesPanel />
      </aside>
      <DiagnosticsBar />
    </div>
  );
}
