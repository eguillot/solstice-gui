import { lazy, Suspense, useRef, useState, type DragEvent } from 'react';
import { useEditorOptions } from '../app/options';
import { useAppStore } from '../app/storeContext';
import { DiagnosticsBar } from './DiagnosticsBar';
import { canSwitchFocus, effectiveFocus, gridTemplate, useLayoutSize, type Focus } from './layout';
import { OutlineTree } from './OutlineTree';
import { PropertiesPanel } from './PropertiesPanel';
import { isTextField, useUnsavedWarning } from './unsaved';
import { useProject } from './useProject';
import { droppedFiles } from '../io/project';
import { historyKey, isSaveKey } from './keys';
import { Toolbar } from './Toolbar';

const TABS: { value: RightTab; label: string }[] = [
  { value: 'properties', label: 'Properties' },
  { value: 'yaml', label: 'YAML' },
];

// three.js is the bulk of the bundle: load it after the UI shell.
const Viewport = lazy(() => import('./Viewport').then((m) => ({ default: m.Viewport })));
// CodeMirror: loaded when the YAML tab is first shown (ADR 0007).
const YamlEditor = lazy(() => import('./YamlEditor').then((m) => ({ default: m.YamlEditor })));

type RightTab = 'properties' | 'yaml';

export function App() {
  const file = useAppStore((s) => s.file);
  const edited = useAppStore((s) => s.edited);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const [tab, setTab] = useState<RightTab>('properties');
  const { guardUnsaved, toolbar, panes } = useEditorOptions();
  // The `panes` option (EMBEDDING.md): which areas exist at all.
  const tabs = TABS.filter((t) => panes[t.value]);
  const areas = { left: panes.tree, view: panes.view3d, right: tabs.length > 0 };
  const shownTab = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;
  const canDrop = toolbar.open;
  const project = useProject();
  const canSave = useAppStore((s) => s.file !== null && s.writable.has(s.file.path));
  useUnsavedWarning(edited.size > 0, guardUnsaved);
  const [dragging, setDragging] = useState(false);
  const [focus, setFocus] = useState<Focus>('both');
  const ref = useRef<HTMLDivElement>(null);
  const size = useLayoutSize(ref);
  const shown = effectiveFocus(focus, size, areas);
  const compact = size === 'compact';

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void project.open(droppedFiles(e.dataTransfer));
  };

  return (
    <div
      ref={ref}
      className={`solstice-gui sg-app sg-app--${size} sg-app--focus-${shown}${dragging ? ' sg-app--dragging' : ''}`}
      style={{ gridTemplate: gridTemplate(size, shown, areas) }}
      // Dropping files opens them: only where the host lets the editor open files.
      onDragOver={
        canDrop
          ? (e) => {
              e.preventDefault();
              setDragging(true);
            }
          : undefined
      }
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={canDrop ? onDrop : undefined}
      onKeyDown={(e) => {
        if (canSave && isSaveKey(e)) {
          e.preventDefault(); // not the browser's "Save page"
          void project.save();
          return;
        }
        // Undo/redo anywhere but in a text field (the YAML pane has its own keys).
        // Form fields map these keys to the store themselves (ParamForm).
        const action = isTextField(e.target) ? undefined : historyKey(e);
        if (!action) return;
        if (action === 'undo') undo();
        else redo();
        e.preventDefault();
      }}
    >
      <Toolbar
        focus={shown}
        onFocus={canSwitchFocus(areas) ? setFocus : undefined}
        compact={compact}
        project={project}
      />
      {areas.left && (
        <aside className="sg-panel sg-panel--left">
          <h2>Scene</h2>
          {file ? (
            <OutlineTree nodes={file.outline} />
          ) : toolbar.open || toolbar.example ? (
            <p className="sg-hint">
              {toolbar.open &&
                'Open or drop a Solstice .yaml file, or the folder that holds it and its STL and PPM files. '}
              {toolbar.example && (
                <>
                  Pick a demo scene in <em>Load example</em>.
                </>
              )}
            </p>
          ) : (
            <p className="sg-hint">No file loaded.</p>
          )}
        </aside>
      )}
      {areas.view && (
        <main className="sg-viewport">
          <Suspense fallback={<p className="sg-hint">Loading 3D view…</p>}>
            <Viewport compact={compact} hidden={shown === 'text'} />
          </Suspense>
        </main>
      )}
      {areas.right && (
        <aside className="sg-panel sg-panel--right">
          {tabs.length > 1 && (
            <div className="sg-tabs" role="tablist" aria-label="Details">
              {tabs.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={shownTab === t.value}
                  className="sg-tab"
                  onClick={() => setTab(t.value)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          <div className="sg-tabpanel" role={tabs.length > 1 ? 'tabpanel' : undefined}>
            {shownTab === 'properties' ? (
              <PropertiesPanel />
            ) : file ? (
              <Suspense fallback={<p className="sg-hint">Loading editor…</p>}>
                <YamlEditor />
              </Suspense>
            ) : (
              <p className="sg-hint">No file loaded.</p>
            )}
          </div>
        </aside>
      )}
      <DiagnosticsBar compact={compact} />
    </div>
  );
}
