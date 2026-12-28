import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { diffPatch, type Patch } from '../edit/patch';
import { azimuthError, elevationError, type SunAngles } from '../geometry/sun';
import type { OutlineKind, OutlineNode } from '../model/outline';
import { App } from '../ui/App';
import { nodeAt } from '../ui/yamlSync';
import { offsetAt, wordAt } from '../yaml/position';
import type { Diagnostic, Severity } from '../yaml/types';
import type { EditorOptionsInput } from './options';
import { OptionsProvider } from './OptionsProvider';
import { allDiagnostics, createAppStore, type InputFile } from './store';
import { StoreProvider } from './StoreProvider';
import { whileLoading } from './loading';
import { isFollowTyping, type FollowTyping } from './follow';
import { isThemeChoice, type ThemeChoice } from './theme';

/** File contents as a host holds them. */
export type Bytes = Blob | Uint8Array;
/** Project files by path, relative to the project root (`docs/EMBEDDING.md`, "Assets"). */
export type Assets = ReadonlyMap<string, Bytes> | Readonly<Record<string, Bytes>>;

/** The YAML scene to edit. */
export interface YamlFile {
  path: string;
  text: string;
}

export interface ChangeEvent {
  /** Path of the edited YAML. */
  path: string;
  /** Its whole text after the edit. */
  text: string;
  /** The change from the previous text: one patch over the smallest span that differs. */
  patches: readonly Patch[];
}

export interface SelectEvent {
  /** Usage path of the selected node (e.g. `3/entity/children/0`), null when none. */
  id: string | null;
  kind?: OutlineKind;
  /** Label shown in the outline (entity name, else anchor, shape…). */
  name?: string;
}

/** A message of the host about the open file, e.g. an error of a Solstice run. */
export interface HostDiagnostic {
  message: string;
  /** Its place, as Solstice gives it: see `selectAt`. */
  line?: number | undefined;
  column?: number | undefined;
  /** Default: `error`. */
  severity?: Severity | undefined;
}

export interface MountOptions extends EditorOptionsInput {
  /** The file to edit; none leaves the editor empty until `setYaml`. */
  yaml?: YamlFile | undefined;
  /** The other project files (STL, PPM), looked up from the YAML's references. */
  assets?: Assets | undefined;
  /**
   * Folder Solstice runs from, relative to the project root: relative STL
   * paths are resolved from it. Default: the YAML's folder.
   */
  runDir?: string | undefined;
  /** After every edit, undo or redo of the text (not after `setYaml`). */
  onChange?: ((change: ChangeEvent) => void) | undefined;
  /** When the selection changes (outline, 3D view, YAML pane or `select`). */
  onSelect?: ((selection: SelectEvent) => void) | undefined;
  /** When the list of diagnostics (parse, schema, STL, meshes, pivots) changes; not those of the host. */
  onDiagnostics?: ((diagnostics: readonly Diagnostic[]) => void) | undefined;
  /**
   * Sun direction of the run, `solstice -D azimuth,elevation` (degrees): the
   * pivots are oriented for it. Not in the file. Default: unset (pivots at
   * rest). Throws a `RangeError` like `setSun` when out of bounds.
   */
  sun?: SunAngles | null | undefined;
  /** When the sun direction changes (the editor's sun control or `setSun`). */
  onSunChange?: ((sun: SunAngles | null) => void) | undefined;
  /**
   * Colours of the panes and the 3D view: `dark` (default), `light`, or
   * `system` to follow `prefers-color-scheme` as it changes. Throws a
   * `RangeError` like `setTheme` for anything else.
   */
  theme?: ThemeChoice | undefined;
  /** When the choice changes (the toolbar's menu or `setTheme`), not when the system does. */
  onThemeChange?: ((theme: ThemeChoice) => void) | undefined;
  /**
   * When the scene follows what is typed: `always`, after a `pause`, or `auto`
   * (default): after a pause when the computer is too slow for the open scene.
   * Throws a `RangeError` for anything else.
   */
  followTyping?: FollowTyping | undefined;
  /** When the user changes it (the 3D view's options). */
  onFollowTypingChange?: ((follow: FollowTyping) => void) | undefined;
}

export interface EditorHandle {
  /**
   * Settles once the `yaml` given to `mount` is shown and its STL files read.
   * It, and a pending `setYaml` or `setAssets`, still settles after `unmount`.
   */
  readonly ready: Promise<void>;
  /** Show another file, dropping the edits and history; `assets` default to the current ones. */
  setYaml(yaml: YamlFile, assets?: Assets): Promise<void>;
  /** The project files changed: re-resolve, keeping the text, history and selection. */
  setAssets(assets: Assets): Promise<void>;
  /** Current text of the YAML, null when none is open. */
  getText(): string | null;
  /** Select a node by usage path and bring it into view. */
  select(id: string | null): void;
  /**
   * Select the node written at a place of the current text and bring it into
   * view, from a Solstice error (`file:line:column`): both from 1, columns in
   * characters; without a column, the first item of the line. Returns its
   * usage path; null, the selection unchanged, when no node is written there.
   */
  selectAt(line: number, column?: number): string | null;
  /**
   * List Solstice's messages about the current text with the editor's own,
   * in place of the previous ones ([] removes them). A click on one selects
   * its node. They go when the text changes: an edit, an undo, `setYaml`.
   */
  setDiagnostics(list: readonly HostDiagnostic[]): void;
  /**
   * Set the sun direction (null: unset), as `solstice -D` takes it: azimuth
   * in [0, 360[, elevation in [0, 90] degrees, else a `RangeError`.
   */
  setSun(sun: SunAngles | null): void;
  /** The sun direction shown, null when unset. */
  getSun(): SunAngles | null;
  /** Set the colours, keeping everything else (file, selection, camera). */
  setTheme(theme: ThemeChoice): void;
  /** The host saved the text: it becomes the baseline of the unsaved-edits guard. */
  markSaved(): void;
  /** Remove the editor: frees React, WebGL and caches. The handle does nothing afterwards. */
  unmount(): void;
}

function inputFiles(assets: Assets | undefined): InputFile[] {
  if (!assets) return [];
  const entries = assets instanceof Map ? [...assets] : Object.entries(assets);
  return entries.map(([path, bytes]: [string, Bytes]) => ({
    path,
    // Copied into a Blob: the host may reuse its buffer.
    blob: bytes instanceof Blob ? bytes : new Blob([bytes.slice()]),
  }));
}

function findNode(nodes: readonly OutlineNode[], id: string): OutlineNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const inner = findNode(n.children, id);
    if (inner) return inner;
  }
  return undefined;
}

/** `sun`, checked as `solstice_args.c` checks `-D` (spec: solstice-format.md#sun). */
function checkSun(sun: SunAngles | null): SunAngles | null {
  if (sun === null) return null;
  const error = azimuthError(sun.azimuth) ?? elevationError(sun.elevation);
  if (error) throw new RangeError(`sun: ${error}`);
  return { azimuth: sun.azimuth, elevation: sun.elevation };
}

function checkTheme(theme: ThemeChoice): ThemeChoice {
  if (!isThemeChoice(theme))
    throw new RangeError(`theme: ${String(theme)} is not dark, light or system`);
  return theme;
}

function checkFollow(follow: FollowTyping): FollowTyping {
  if (!isFollowTyping(follow))
    throw new RangeError(`followTyping: ${String(follow)} is not auto, always or pause`);
  return follow;
}

function hostDiagnostic(text: string, d: HostDiagnostic): Diagnostic {
  const out: Diagnostic = { severity: d.severity ?? 'error', message: d.message };
  if (d.line === undefined) return out;
  out.line = d.line;
  if (d.column !== undefined) out.col = d.column;
  const range = wordAt(text, d.line, d.column);
  if (range) out.range = range;
  return out;
}

const diagnosticsKey = (list: readonly Diagnostic[]) =>
  JSON.stringify(list.map((d) => [d.severity, d.message, d.line, d.col, d.spec]));

/**
 * Mount an editor in `element` (ADR 0006, `docs/EMBEDDING.md`): the only
 * entry point, used by the standalone app too. Each call makes an
 * independent editor with its own store; React stays inside.
 */
export function mount(element: HTMLElement, options: MountOptions = {}): EditorHandle {
  const store = createAppStore({
    runDir: options.runDir,
    theme: checkTheme(options.theme ?? 'dark'),
    followTyping: checkFollow(options.followTyping ?? 'auto'),
  });
  if (options.sun) store.getState().setSun(checkSun(options.sun));
  let assets = inputFiles(options.assets);
  let mounted = true;
  let lastDiagnostics = diagnosticsKey([]);

  const unsubscribe = store.subscribe((s, prev) => {
    const file = s.file;
    const before = prev.file;
    // An edit, undo or redo (not a load, whatever is pending): see editCount.
    if (options.onChange && s.editCount !== prev.editCount && file && before) {
      const patch = diffPatch(before.yaml.text, file.yaml.text);
      if (patch) options.onChange({ path: file.path, text: file.yaml.text, patches: [patch] });
    }
    if (options.onSelect && s.selection !== prev.selection) {
      const node = s.selection === null || !file ? undefined : findNode(file.outline, s.selection);
      options.onSelect(
        node ? { id: node.id, kind: node.kind, name: node.label } : { id: s.selection },
      );
    }
    if (options.onSunChange && s.sun !== prev.sun) options.onSunChange(s.sun);
    if (options.onThemeChange && s.theme !== prev.theme) options.onThemeChange(s.theme);
    if (options.onFollowTypingChange && s.followTyping !== prev.followTyping)
      options.onFollowTypingChange(s.followTyping);
    if (options.onDiagnostics && file !== before) {
      const list = file ? allDiagnostics(file) : [];
      const key = diagnosticsKey(list);
      if (key !== lastDiagnostics) {
        lastDiagnostics = key;
        options.onDiagnostics(list);
      }
    }
  });

  async function open(yaml: YamlFile): Promise<void> {
    const files = [...assets, { path: yaml.path, blob: new Blob([yaml.text]) }];
    await whileLoading(store, () => store.getState().openFiles(files, yaml.path));
  }

  const root = createRoot(element);
  root.render(
    <StrictMode>
      <OptionsProvider options={options}>
        <StoreProvider store={store}>
          <App />
        </StoreProvider>
      </OptionsProvider>
    </StrictMode>,
  );

  return {
    ready: options.yaml ? open(options.yaml) : Promise.resolve(),
    setYaml: async (yaml, next) => {
      if (!mounted) return;
      if (next) assets = inputFiles(next);
      await open(yaml);
    },
    setAssets: async (next) => {
      if (!mounted) return;
      assets = inputFiles(next);
      const files = assets;
      await whileLoading(store, () => store.getState().setAssets(files));
    },
    getText: () => store.getState().currentText(),
    select: (id) => {
      if (!mounted) return;
      if (id === null) store.getState().select(null);
      else store.getState().reveal(id);
    },
    selectAt: (line, column) => {
      if (mounted) store.getState().settle();
      const { file, reveal } = store.getState();
      if (!mounted || !file) return null;
      const offset = offsetAt(file.yaml.text, line, column);
      const node = offset === undefined ? undefined : nodeAt(file.outline, offset);
      if (!node) return null;
      reveal(node.id);
      return node.id;
    },
    setDiagnostics: (list) => {
      if (mounted) store.getState().settle();
      const { file, setHostDiagnostics } = store.getState();
      if (!mounted || !file) return;
      setHostDiagnostics(list.map((d) => hostDiagnostic(file.yaml.text, d)));
    },
    setSun: (sun) => {
      const checked = checkSun(sun);
      if (mounted) store.getState().setSun(checked);
    },
    getSun: () => store.getState().sun,
    setTheme: (theme) => {
      const checked = checkTheme(theme);
      if (mounted) store.getState().setTheme(checked);
    },
    markSaved: () => {
      if (mounted) store.getState().markSaved();
    },
    unmount: () => {
      if (!mounted) return;
      store.getState().settle(); // the last change is reported
      mounted = false;
      unsubscribe();
      root.unmount();
    },
  };
}
