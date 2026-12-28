import { useRef, useState, type ChangeEvent } from 'react';
import { whileLoading } from '../app/loading';
import type { InputFile } from '../app/store';
import { useEditorOptions } from '../app/options';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { isThemeChoice } from '../app/theme';
import { downloadText } from '../io/files';
import { canPickFolder, pickFolder } from '../io/project';
import { exportYaml } from '../yaml/load';
import type { Focus } from './layout';
import { confirmDiscard } from './unsaved';
import type { Project } from './useProject';

/** Files from an <input>, keyed by their path inside the chosen folder if any. */
function inputFiles(e: ChangeEvent<HTMLInputElement>): InputFile[] {
  return Array.from(e.target.files ?? []).map((f) => ({
    path: f.webkitRelativePath || f.name,
    blob: f,
  }));
}

const FOCI: { value: Focus; label: string; title: string }[] = [
  { value: 'text', label: 'Text', title: 'Tree and properties only' },
  { value: 'both', label: 'Both', title: 'Tree, 3D view and properties' },
  { value: '3d', label: '3D', title: '3D view only' },
];

interface ToolbarProps {
  /** Focus actually shown (see effectiveFocus). */
  focus: Focus;
  /** Absent when the switch is not shown (options `panes` and `toolbar.focus`). */
  onFocus?: ((focus: Focus) => void) | undefined;
  /** Compact layout: no side by side panes, so no `Both`. */
  compact: boolean;
  project: Project;
}

/** What Save does, or why it cannot: a disabled button alone would not say. */
function saveTitle(open: boolean, canSave: boolean, canPick: boolean): string {
  if (canSave || !open) return 'Write your edits to the file on the disk (Ctrl+S)';
  return canPick
    ? 'This scene was not opened from a folder on your disk, so there is no file to write. ' +
        'Export it, then use “Open folder…” on the folder that holds it.'
    : 'This browser cannot write files from this page: use Export. ' +
        'Chrome and Edge can, on an HTTPS or localhost address.';
}

export function Toolbar({ focus, onFocus, compact, project }: ToolbarProps) {
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const file = useAppStore((s) => s.file);
  const store = useAppStoreApi();
  const candidates = useAppStore((s) => s.candidates);
  const openFiles = useAppStore((s) => s.openFiles);
  const switchTo = useAppStore((s) => s.switchTo);
  const folders = useAppStore((s) => s.folders);
  const setRunDir = useAppStore((s) => s.setRunDir);
  const history = useAppStore((s) => s.history);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const edited = useAppStore((s) => s.edited);
  const markSaved = useAppStore((s) => s.markSaved);
  const canSave = useAppStore((s) => s.file !== null && s.writable.has(s.file.path));
  const canReload = useAppStore((s) => s.canReload);
  // A host that states the run folder decides it (EMBEDDING.md, "Run folder").
  const hostRunDir = useAppStore((s) => s.runDirPinned === 'host');
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const { guardUnsaved, toolbar, examples } = useEditorOptions();
  const undoStep = history.undo.at(-1);
  const redoStep = history.redo.at(-1);

  const [exampleError, setExampleError] = useState(false);
  /** The latest example asked for: a slower, earlier one must not replace it. */
  const asked = useRef('');
  const openExample = async (id: string) => {
    const example = examples.find((x) => x.id === id);
    if (!example || !confirmDiscard(edited, guardUnsaved)) return;
    asked.current = id;
    try {
      await whileLoading(store, async () => {
        const files = await example.load();
        setExampleError(false);
        if (asked.current === id) await openFiles(files);
      });
    } catch {
      setExampleError(true);
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    void project.open({ files: inputFiles(e) });
    e.target.value = '';
  };

  return (
    <header className="sg-toolbar">
      {toolbar.title && <strong className="sg-toolbar__title">Solstice GUI</strong>}
      {onFocus && (
        <span className="sg-focus" role="group" aria-label="Panes">
          {FOCI.filter((f) => !(compact && f.value === 'both')).map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={focus === f.value}
              title={f.title}
              onClick={() => onFocus(f.value)}
            >
              {f.label}
            </button>
          ))}
        </span>
      )}
      {toolbar.open && (
        <>
          <button
            type="button"
            onClick={() => filesRef.current?.click()}
            title="Open a YAML scene, with its STL and PPM files if any; or add those files to the open scene"
          >
            Open files…
          </button>
          <input
            ref={filesRef}
            type="file"
            accept=".yaml,.yml,.stl,.ppm"
            multiple
            hidden
            onChange={onPick}
          />
          <button
            type="button"
            onClick={() => {
              // Chrome and Edge: a folder that can be saved to and read again (ADR 0008).
              const ask = () => folderRef.current?.click();
              if (canPickFolder()) void project.open(pickFolder(ask));
              else ask();
            }}
            title="Open a project folder: the YAML scenes, and the STL and PPM files they refer to"
          >
            Open folder…
          </button>
          <input
            ref={(el) => {
              folderRef.current = el;
              el?.setAttribute('webkitdirectory', '');
            }}
            type="file"
            hidden
            onChange={onPick}
          />
        </>
      )}
      {examples.length > 0 && (
        // A menu: always back on its title, since the open file is shown beside.
        <select
          className="sg-example"
          aria-label="Load example"
          value=""
          onChange={(e) => void openExample(e.target.value)}
        >
          <option value="" disabled>
            Load example…
          </option>
          {examples.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
      )}
      {project.error && <span role="alert">{project.error}</span>}
      {exampleError && <span role="alert">The example could not be loaded.</span>}
      <span className="sg-group" role="group" aria-label="History">
        <button
          type="button"
          disabled={!undoStep}
          onClick={undo}
          title={undoStep ? `Undo ${undoStep.label} (Ctrl+Z)` : 'Nothing to undo'}
          aria-label="Undo"
        >
          ↶
        </button>
        <button
          type="button"
          disabled={!redoStep}
          onClick={redo}
          title={redoStep ? `Redo ${redoStep.label} (Ctrl+Shift+Z)` : 'Nothing to redo'}
          aria-label="Redo"
        >
          ↷
        </button>
      </span>
      {(toolbar.open || canSave) && (
        <button
          type="button"
          disabled={!file || !canSave || !edited.has(file.path)}
          onClick={() => void project.save()}
          title={saveTitle(file !== null, canSave, canPickFolder())}
        >
          Save
        </button>
      )}
      {canReload && (
        <button
          type="button"
          onClick={() => void project.reload()}
          title="Read the files again from the disk: STL, PPM and scenes changed by another program"
        >
          Reload
        </button>
      )}
      {toolbar.export && (
        <button
          type="button"
          disabled={!file}
          onClick={() => {
            store.getState().settle();
            const { file } = store.getState();
            if (!file) return;
            downloadText(file.name, exportYaml(file.yaml));
            // An export is the save of a browser app: the text becomes the baseline.
            // Not with Save: the file on the disk is still the old one.
            if (!canSave) markSaved();
          }}
          title={
            'Download the YAML: the original text with your edits, nothing else changed.' +
            (canSave ? '' : ' Counts as a save.')
          }
        >
          Export
        </button>
      )}
      <span className="sg-toolbar__file">
        {candidates.length > 1 && file ? (
          <select
            value={file.path}
            onChange={(e) => {
              const path = e.target.value;
              void whileLoading(store, () => switchTo(path));
            }}
            aria-label="Scene"
          >
            {candidates.map((c) => (
              <option key={c} value={c}>
                {c}
                {edited.has(c) && c !== file.path ? ' ●' : ''}
              </option>
            ))}
          </select>
        ) : (
          (file?.path ?? 'No file')
        )}
        {file && edited.has(file.path) && (
          <span
            className="sg-toolbar__edited"
            title={`Edited: ${canSave ? 'Save' : 'Export'} to keep the changes`}
          >
            {' '}
            ●
          </span>
        )}
      </span>
      {file && folders.length > 1 && !hostRunDir ? (
        <label
          className="sg-toolbar__run"
          title="Folder Solstice would be run from: relative STL and PPM paths are resolved from it"
        >
          Run from{' '}
          <select
            value={file.runDir}
            onChange={(e) => {
              const dir = e.target.value;
              void whileLoading(store, () => setRunDir(dir));
            }}
            aria-label="Run folder"
          >
            {folders.map((d) => (
              <option key={d} value={d}>
                {d === '' ? '(selection root)' : `${d}/`}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {toolbar.theme && (
        <select
          value={theme}
          onChange={(e) => {
            if (isThemeChoice(e.target.value)) setTheme(e.target.value);
          }}
          aria-label="Theme"
          title="Theme: colours of the panes and the 3D view"
        >
          <option value="system">System</option>
          <option value="light">Day</option>
          <option value="dark">Night</option>
        </select>
      )}
    </header>
  );
}
