import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from 'react';
import { useEditorOptions } from '../app/options';
import { useTheme } from '../app/theme';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { findNode } from '../model/outline';
import { DiagnosticsBar } from './DiagnosticsBar';
import {
  canSwitchFocus,
  controlsInBar,
  effectiveFocus,
  gridTemplate,
  useLayoutSize,
  type Focus,
} from './layout';
import { LoadingWheel, PaneLoading } from './LoadingWheel';
import { loadPane } from './loadPane';
import { OutlineTree } from './OutlineTree';
import { PaneGuard } from './PaneGuard';
import { PropertiesPanel } from './PropertiesPanel';
import { isTextField, useUnsavedWarning } from './unsaved';
import { useProject, useSaveKey } from './useProject';
import { droppedFiles } from '../io/project';
import { historyKey } from './keys';
import { Toolbar } from './Toolbar';
import { ViewGuard } from './ViewGuard';

const TABS: { value: RightTab; label: string }[] = [
  { value: 'properties', label: 'Properties' },
  { value: 'yaml', label: 'YAML' },
];

// three.js is the bulk of the bundle: load it after the UI shell.
const Viewport = lazy(() => loadPane(import('./Viewport'), (m) => m.Viewport));
// CodeMirror: loaded when the YAML tab is first shown (ADR 0007).
const YamlEditor = lazy(() => loadPane(import('./YamlEditor'), (m) => m.YamlEditor));

type RightTab = 'properties' | 'yaml';

export function App() {
  const file = useAppStore((s) => s.file);
  const edited = useAppStore((s) => s.edited);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const theme = useTheme();
  const [tab, setTab] = useState<RightTab>('properties');
  const { guardUnsaved, toolbar, examples, panes } = useEditorOptions();
  // The `panes` option (EMBEDDING.md): which areas exist at all.
  const tabs = TABS.filter((t) => panes[t.value]);
  const areas = { left: panes.tree, view: panes.view3d, right: tabs.length > 0 };
  const shownTab = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;
  const canDrop = toolbar.open;
  const ref = useRef<HTMLDivElement>(null);
  const project = useProject();
  useSaveKey(ref, project.save);
  useUnsavedWarning(edited.size > 0, guardUnsaved);
  const [dragging, setDragging] = useState(false);
  const [focus, setFocus] = useState<Focus>('both');
  const { size, height } = useLayoutSize(ref);
  const compact = size === 'compact';
  // Without the switch, nothing could undo a focus chosen while it was shown
  // (a phone turned, a pane of the host resized): both.
  const canSwitch = canSwitchFocus(areas) && (toolbar.focus || compact);
  const shown = effectiveFocus(canSwitch ? focus : 'both', size, areas);

  /** Place of the 3D view's controls in the bottom bar, when they go there. */
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const inBar = areas.view && controlsInBar(height, shown);

  // A node revealed from outside the panes (the host, a diagnostic) must be seen.
  const store = useAppStoreApi();
  useEffect(
    () =>
      store.subscribe((s, before) => {
        if (s.revealTick === before.revealTick) return;
        if (!s.file || s.selection === null || !findNode(s.file.outline, s.selection)) return;
        setFocus((f) => (effectiveFocus(f, size) === '3d' ? (compact ? 'text' : 'both') : f));
      }),
    [store, size, compact],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void project.open(droppedFiles(e.dataTransfer));
  };

  return (
    <div
      ref={ref}
      data-sg-theme={theme}
      // A click in the 3D view gives the app the focus, hence its keys (undo, redo).
      tabIndex={-1}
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
        onFocus={canSwitch ? setFocus : undefined}
        compact={compact}
        project={project}
      />
      {areas.left && (
        <aside className="sg-panel sg-panel--left">
          <h2>Scene</h2>
          {file ? (
            <OutlineTree nodes={file.outline} />
          ) : toolbar.open || examples.length > 0 ? (
            <p className="sg-hint">
              {toolbar.open &&
                'Open or drop a Solstice .yaml file, or the folder that holds it and its STL and PPM files. '}
              {examples.length > 0 && (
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
          <ViewGuard>
            <Suspense fallback={<PaneLoading />}>
              <Viewport compact={compact} hidden={shown === 'text'} bar={inBar ? bar : undefined} />
            </Suspense>
          </ViewGuard>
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
              <PaneGuard key="properties" name="properties pane" ofSelection>
                <PropertiesPanel />
              </PaneGuard>
            ) : file ? (
              <PaneGuard key="yaml" name="YAML editor">
                <Suspense fallback={<p className="sg-hint">Loading editor…</p>}>
                  <YamlEditor />
                </Suspense>
              </PaneGuard>
            ) : (
              <p className="sg-hint">No file loaded.</p>
            )}
          </div>
        </aside>
      )}
      <footer className="sg-bar">
        <DiagnosticsBar compact={compact} />
        {inBar && <div ref={setBar} className="sg-bar__view" />}
      </footer>
      <LoadingWheel />
    </div>
  );
}
