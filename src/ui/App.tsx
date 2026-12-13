import { lazy, Suspense, useCallback, useRef, useState, type DragEvent } from 'react';
import { useAppStore } from '../app/storeContext';
import { DiagnosticsBar } from './DiagnosticsBar';
import { effectiveFocus, useLayoutSize, type Focus } from './layout';
import { OutlineTree } from './OutlineTree';
import { PropertiesPanel } from './PropertiesPanel';
import { Toolbar } from './Toolbar';

// three.js is the bulk of the bundle: load it after the UI shell.
const Viewport = lazy(() => import('./Viewport').then((m) => ({ default: m.Viewport })));

export function App() {
  const openFiles = useAppStore((s) => s.openFiles);
  const file = useAppStore((s) => s.file);
  const [dragging, setDragging] = useState(false);
  const [focus, setFocus] = useState<Focus>('both');
  const ref = useRef<HTMLDivElement>(null);
  const size = useLayoutSize(ref);
  const shown = effectiveFocus(focus, size);
  const compact = size === 'compact';

  const onDrop = useCallback(
    async (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const dropped = Array.from(e.dataTransfer.files).map((f) => ({ path: f.name, blob: f }));
      if (dropped.length > 0) await openFiles(dropped);
    },
    [openFiles],
  );

  return (
    <div
      ref={ref}
      className={`solstice-gui sg-app sg-app--${size} sg-app--focus-${shown}${dragging ? ' sg-app--dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <Toolbar focus={shown} onFocus={setFocus} compact={compact} />
      <aside className="sg-panel sg-panel--left">
        <h2>Scene</h2>
        {file ? (
          <OutlineTree nodes={file.outline} />
        ) : (
          <p className="sg-hint">
            Open or drop a Solstice .yaml file (with its STL files), or click <em>Load example</em>.
          </p>
        )}
      </aside>
      <main className="sg-viewport">
        <Suspense fallback={<p className="sg-hint">Loading 3D view…</p>}>
          <Viewport compact={compact} hidden={shown === 'text'} />
        </Suspense>
      </main>
      <aside className="sg-panel sg-panel--right">
        <h2>Properties</h2>
        <PropertiesPanel />
      </aside>
      <DiagnosticsBar compact={compact} />
    </div>
  );
}
