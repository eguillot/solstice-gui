import { useRef, type ChangeEvent } from 'react';
import type { InputFile } from '../app/store';
import { useEditorOptions } from '../app/options';
import { useAppStore } from '../app/storeContext';
import { downloadText } from '../io/files';
import { exportYaml } from '../yaml/load';
import type { Focus } from './layout';
import { confirmDiscard } from './unsaved';
// Bundled verbatim (`?raw`), so the demo page works without local files.
import exampleText from '../../examples/heliostat-field.yaml?raw';
import exampleStl from '../../examples/assets/control-room.stl?raw';

const EXAMPLE: InputFile[] = [
  { path: 'examples/heliostat-field.yaml', blob: new Blob([exampleText]) },
  { path: 'examples/assets/control-room.stl', blob: new Blob([exampleStl]) },
];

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
  /** Absent when there is no choice (a pane turned off by the `panes` option). */
  onFocus?: ((focus: Focus) => void) | undefined;
  /** Compact layout: no side by side panes, so no `Both`. */
  compact: boolean;
}

export function Toolbar({ focus, onFocus, compact }: ToolbarProps) {
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const file = useAppStore((s) => s.file);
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
  const { guardUnsaved, toolbar } = useEditorOptions();
  const undoStep = history.undo.at(-1);
  const redoStep = history.redo.at(-1);
  const open = (files: InputFile[]) => {
    if (confirmDiscard(edited, guardUnsaved)) void openFiles(files);
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    open(inputFiles(e));
    e.target.value = '';
  };

  return (
    <header className="sg-toolbar">
      <strong className="sg-toolbar__title">Solstice GUI</strong>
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
            title="Open a YAML scene, with its STL files if any"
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
            onClick={() => folderRef.current?.click()}
            title="Open a folder: the YAML scene and the STL files it references"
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
      {toolbar.example && (
        <button type="button" onClick={() => open(EXAMPLE)}>
          Load example
        </button>
      )}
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
      {toolbar.export && (
        <button
          type="button"
          disabled={!file}
          onClick={() => {
            if (!file) return;
            downloadText(file.name, exportYaml(file.yaml));
            // An export is the save of a browser app: the text becomes the baseline.
            markSaved();
          }}
          title="Download the YAML: the original text with your edits, nothing else changed. Counts as a save."
        >
          Export
        </button>
      )}
      <span className="sg-toolbar__file">
        {candidates.length > 1 && file ? (
          <select
            value={file.path}
            onChange={(e) => void switchTo(e.target.value)}
            aria-label="Scene"
          >
            {candidates.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        ) : (
          (file?.path ?? 'No file')
        )}
        {file && edited.has(file.path) && (
          <span className="sg-toolbar__edited" title="Edited: Export to keep the changes">
            {' '}
            ●
          </span>
        )}
      </span>
      {file && folders.length > 1 ? (
        <label
          className="sg-toolbar__run"
          title="Folder Solstice would be run from: relative STL paths are resolved from it"
        >
          Run from{' '}
          <select
            value={file.runDir}
            onChange={(e) => void setRunDir(e.target.value)}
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
    </header>
  );
}
