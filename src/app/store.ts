import { createStore, type StoreApi } from 'zustand/vanilla';
import type { FollowTyping } from './follow';
import type { ThemeChoice } from './theme';
import type { Mesh } from '../geometry/mesh';
import { readPpm } from '../geometry/ppm';
import { parseStl } from '../geometry/stl';
import type { SunAngles } from '../geometry/sun';
import { defaultRunDir, dirname, folders, resolveAsset, type AssetFiles } from '../io/assets';
import {
  EMPTY_HISTORY,
  record,
  redo as redoStep,
  undo as undoStep,
  type Applied,
  type EditOptions,
  type History,
} from '../edit/history';
import { heliostatsAt, mapHeliostats } from '../edit/group';
import { readField, type Field } from '../edit/heliostats';
import { diffPatch, type Patch } from '../edit/patch';
import { mapSelection } from '../edit/selection';
import { readTextFile, sameBytes } from '../io/files';
import { allowWriting, writeText } from '../io/project';
import { holderIn } from '../model/holder';
import { buildOutline, type OutlineNode } from '../model/outline';
import { DEFAULT_TREE_VIEW, openTo, type TreeView } from '../model/treeView';
import { orientPivots, type PivotPoses } from '../model/pivots';
import { buildSceneModel, normalMapPaths, stlPaths, type SceneModel } from '../model/scene';
import { loadYaml, type LoadedYaml } from '../yaml/load';
import type { Diagnostic } from '../yaml/types';

/** A file the scene refers to: `T` is what is kept of it once read. */
export type AssetEntry<T> =
  | { status: 'loading' }
  | ({ status: 'ok'; key: string } & T)
  | { status: 'missing'; absolute: boolean; sameName: string[] }
  | { status: 'error'; key: string; message: string };
export type StlEntry = AssetEntry<{ mesh: Mesh; binary: boolean }>;
/** A normal map: checked as Solstice reads it, not drawn. */
export type ImageEntry = AssetEntry<{ warnings: readonly string[] }>;

/** A reference still to be read: the path written, and the file it stands for. */
interface Pending {
  kind: 'stl' | 'images';
  ref: string;
  key: string;
}

export interface OpenFile {
  /** Path of the YAML among the opened files (e.g. `plant/scene.yaml`). */
  path: string;
  name: string;
  yaml: LoadedYaml;
  outline: OutlineNode[];
  scene: SceneModel;
  /** Its heliostats and their states (ADR 0010); absent when they cannot be read. */
  field?: Field;
  fieldError?: string;
  /** Pivot orientations for the current sun direction, and their diagnostics. */
  pivots: PivotPoses;
  assets: AssetFiles;
  /**
   * Folder standing for Solstice's working directory (Q5); `''` = selection
   * root. Defaults to the YAML's folder unless the user pinned one.
   */
  runDir: string;
  /** Diagnostics found while meshing, by object id (reported by the 3D view). */
  meshDiagnostics: ReadonlyMap<string, readonly Diagnostic[]>;
  /** STL meshes by path as written in the YAML. */
  stl: ReadonlyMap<string, StlEntry>;
  /** Normal maps (PPM) by path as written in the YAML. */
  images: ReadonlyMap<string, ImageEntry>;
}

export interface InputFile {
  path: string;
  blob: Blob;
  /** Reads and writes the file on the disk, where the browser allows it (ADR 0008). */
  handle?: FileSystemFileHandle;
}

/** Reads again the files of a folder that was opened. */
type ReadAgain = () => Promise<InputFile[]>;

/** Files opened or added at once, under `folder`. */
interface Origin {
  folder: string;
  files: InputFile[];
  read?: ReadAgain | undefined;
}

export interface AppState {
  file: OpenFile | null;
  /** YAML files available among the opened files (folder with several scenes). */
  candidates: string[];
  /** Folders of the opened files, candidates for the run folder. */
  folders: string[];
  /**
   * Who fixed the run folder, kept when switching scenes: the host (its
   * `runDir` option), or the user with "Run from". False: the YAML's folder.
   */
  runDirPinned: 'host' | 'user' | false;
  selection: string | null;
  /** Ids of the heliostats selected together, two at least; `selection` is then null. */
  group: ReadonlySet<string>;
  /** Whether clicks add to the heliostats selected, and a drag in the 3D view draws a shape. */
  picking: boolean;
  setPicking: (picking: boolean) => void;
  /** What the host found in the open file's text (a Solstice run): dropped when the text changes. */
  hostDiagnostics: readonly Diagnostic[];
  setHostDiagnostics: (list: readonly Diagnostic[]) => void;
  /**
   * Sun direction of the run (spec: solstice-format.md#sun): not in the
   * file, `solstice -D azimuth,elevation`. Unset until chosen; kept when
   * another scene is opened.
   */
  sun: SunAngles | null;
  /** With `typing`, the pivots turn at the next pause if they are slow to (`followTyping`). */
  setSun: (sun: SunAngles | null, options?: { typing?: boolean }) => void;
  /** Colours asked for (theme.ts gives the ones shown). */
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  /** Whether typing waits for a pause; "slow" below supposes `auto`. */
  followTyping: FollowTyping;
  setFollowTyping: (follow: FollowTyping) => void;
  /**
   * Open a set of files; the YAML shown is `prefer` or the first one found.
   * The run folder is the host's (`createAppStore`), else the YAML's folder.
   * `read` reads the files again, for `reload`.
   */
  openFiles: (files: InputFile[], prefer?: string, read?: ReadAgain) => Promise<void>;
  /** Switch to another YAML among the already opened files (keeps a pinned run folder). */
  switchTo: (path: string) => Promise<void>;
  /**
   * Replace the files other than the open YAML (STL, PPM, other scenes) and
   * re-resolve the references, keeping the open file's text, history and
   * selection. For a host whose project changed (ADR 0006).
   */
  setAssets: (files: InputFile[]) => Promise<void>;
  /**
   * Add files next to the open YAML (paths relative to its folder), or
   * replace those of the same path: a scene opened without its STL or PPM.
   */
  addAssets: (files: InputFile[], read?: ReadAgain) => Promise<void>;
  /** Paths of the files that `save` can write (ADR 0008). */
  writable: ReadonlySet<string>;
  /** Whether `reload` can read files again. */
  canReload: boolean;
  /**
   * Write the open file's text to the disk; it becomes the baseline.
   * `changed`: nothing was written, because the file is no longer the one
   * that was read or saved, unless `overwrite`. Throws when it cannot write.
   */
  save: (overwrite?: boolean) => Promise<'saved' | 'changed'>;
  /**
   * Read the opened files again: STL, PPM, other scenes, and the open one,
   * as an edit that can be undone. `changed`: the open file differs on the
   * disk but has unsaved edits, so it was left alone, unless `replace`.
   */
  reload: (replace?: boolean) => Promise<'done' | 'changed'>;
  /** Pin the run folder and re-resolve the STL paths. */
  setRunDir: (dir: string) => Promise<void>;
  /** Select a node; the tree opens down to it. */
  select: (id: string | null) => void;
  /**
   * Add the heliostat that holds a node, or those under it, to the ones selected;
   * take them out when all are. Nothing for a node without one.
   */
  toggle: (id: string) => void;
  /** Add heliostats to the ones selected, or take them out. */
  pick: (ids: readonly string[], options: { mode: 'add' | 'remove' }) => void;
  /** How the tree is shown: `grouped` lasts as long as the editor, the open nodes as the file. */
  tree: TreeView;
  setTree: (tree: TreeView) => void;
  /**
   * Counter bumped by `reveal`: views showing the source (YAML pane) bring
   * the selected node into view when it changes, even if the selection did not.
   */
  revealTick: number;
  /** Select `id` and ask the source views to show it (a click on the tree). */
  reveal: (id: string) => void;
  /**
   * Undo/redo history of the open file (ADR 0007). Kept per file while the
   * files stay open: switching scenes and back restores text and history.
   */
  history: History;
  /**
   * Bumped, in the same update as the new text, by every edit, undo and redo
   * of the open file, never by opening, switching or re-resolving files: how
   * an observer (mount's onChange) tells a change of the text from a load.
   */
  editCount: number;
  /** Bumped when a file is shown, never by an edit or by files read again: the 3D view frames it. */
  loadCount: number;
  /** How many things are being loaded: the waiting wheel shows above 0 (`whileLoading`). */
  loading: number;
  /**
   * Paths of the opened files whose text differs from the file read (unsaved
   * edits). Opening other files discards them: the UI asks first.
   */
  edited: ReadonlySet<string>;
  /**
   * Apply text patches to the open file as one undoable step (or merged into
   * the last). They start from `file`'s text, or, with `typing`, from
   * `currentText()`.
   */
  edit: (patches: readonly Patch[], options: EditOptions & { typing?: boolean }) => void;
  /**
   * True while a scene slow to read waits for a pause in typing (ADR 0007):
   * `history` and `edited` are up to date, `file` is still the scene before
   * the typing. Whatever needs the text calls `currentText`, or `settle` first.
   */
  waiting: boolean;
  /** The open file's text, what was just typed included. */
  currentText: () => string | null;
  /** Read what was typed now, not at the next pause. */
  settle: () => void;
  /**
   * Run what writes the value typed in a field, which starts from `file`: now,
   * or at the next pause in a scene slow to read. A later call with the same
   * `key` replaces it. True when it waits.
   */
  writeTyped: (key: string, write: () => void) => boolean;
  /** Replace the whole text (host editor, paste): recorded as the minimal patch. */
  replaceText: (text: string, options: EditOptions) => void;
  undo: () => void;
  redo: () => void;
  /**
   * The open file's current text was saved (exported): it becomes the
   * baseline, so the file is no longer edited until the next change. Undo
   * past it marks it edited again.
   */
  markSaved: () => void;
  /** Record the diagnostics of meshing one object (D10 holes, display caps…); applied in batches. */
  reportMeshDiagnostics: (objectId: string, diagnostics: readonly Diagnostic[]) => void;
}

export const isYaml = (p: string) => /\.ya?ml$/i.test(p);
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export type AppStore = StoreApi<AppState>;

/** A scene that takes longer than this to read, or its pivots to turn, waits for a pause in typing… */
const SLOW_MS = 50;
/** …of this length. */
export const TYPING_PAUSE_MS = 500;

/**
 * A new, independent editor state. One per editor instance (ADR 0006): nothing
 * lives at module level, so several editors can share a page and an unmounted
 * one leaves nothing behind. Components reach it through `StoreProvider`.
 * `runDir`: the run folder a host states, kept whatever is opened and however.
 * `slowMs`: from what time typing waits for a pause (for tests).
 */
export function createAppStore({
  runDir,
  theme = 'dark',
  followTyping = 'auto',
  slowMs = SLOW_MS,
}: {
  runDir?: string | undefined;
  theme?: ThemeChoice | undefined;
  followTyping?: FollowTyping | undefined;
  slowMs?: number | undefined;
} = {}): AppStore {
  return createStore<AppState>((set, get) => {
    /** Bumped when another file or run folder is shown: STL loads for the previous one are dropped. */
    let generation = 0;
    /** Mesh diagnostics waiting to be applied in one store update (see reportMeshDiagnostics). */
    const pendingMeshReports = new Map<string, readonly Diagnostic[]>();
    let flushScheduled = false;
    /** Text and history of every file edited since the files were opened, by path. */
    const sessions = new Map<string, { text: string; history: History }>();
    /** Text of each file as read from disk, to tell edited files apart. */
    const originals = new Map<string, string>();
    /** Files on the disk, by path. */
    let handles = new Map<string, FileSystemFileHandle>();
    let origins: Origin[] = [];
    /** Scenes read from bytes that are not UTF-8: writing their text would change other bytes. */
    const notUtf8 = new Set<string>();

    /** Typed but not read yet: the text, and the patches from `file`'s text to it. */
    let typed: { text: string; applied: Patch[]; timer: ReturnType<typeof setTimeout> } | null =
      null;
    /** The value typed in a field, not written yet. */
    let field: { key: string; write: () => void; timer: ReturnType<typeof setTimeout> } | null =
      null;
    /** Other files are being opened: the open scene goes with its edits, whatever is typed in it. */
    let leaving = false;
    /** Set while the pivots wait to be turned to `sun`. */
    let sunTimer: ReturnType<typeof setTimeout> | undefined;
    /** Time the open scene last took to read. */
    let readingMs = 0;
    /** Time the pivots last took to turn, up to the 3D view: much less than reading. */
    let turningMs = 0;
    const waits = (ms: number) => {
      const follow = get().followTyping;
      return follow === 'auto' ? ms > slowMs : follow === 'pause';
    };

    const currentText = () => {
      if (field) settle();
      return typed?.text ?? get().file?.yaml.text ?? null;
    };

    function turnPivots(): void {
      clearTimeout(sunTimer);
      const { file, sun } = get();
      if (!file) return;
      const start = performance.now();
      set({ file: { ...file, pivots: orientPivots(file.scene, sun) } });
      // Timers run once the interface has followed.
      setTimeout(() => {
        turningMs = performance.now() - start;
      });
    }

    const placed = (folder: string, files: readonly InputFile[]): InputFile[] =>
      folder ? files.map((f) => ({ ...f, path: `${folder}/${f.path}` })) : [...files];

    function setHandles(files: readonly InputFile[]): void {
      handles = new Map(files.flatMap((f) => (f.handle ? [[f.path, f.handle] as const] : [])));
      set({ writable: new Set(handles.keys()), canReload: origins.some((o) => o.read) });
    }

    /** The file as it is now: a `File` can no longer be read once its file changed. */
    const readNow = async (path: string, blob: Blob): Promise<Blob> =>
      (await handles.get(path)?.getFile()) ?? blob;

    /** Text of a scene as the disk has it, noting whether `save` can write it back. */
    async function readScene(path: string, blob: Blob): Promise<string> {
      const text = await readTextFile(blob);
      if (await sameBytes(blob, text)) notUtf8.delete(path);
      else notUtf8.add(path);
      return text;
    }

    /** `text` is what the file of `path` holds: the edited mark compares with it. */
    function setBaseline(path: string, text: string): void {
      originals.set(path, text);
      const file = get().file;
      const now = file?.path === path ? currentText() : sessions.get(path)?.text;
      const edited = new Set(get().edited);
      if (now === undefined || now === text) edited.delete(path);
      else edited.add(path);
      set({ edited });
    }

    /** Keep the text and history of the open file, and its edited mark. */
    function keepSession(path: string, text: string, history: History): void {
      if (leaving) return; // `path` may be one of the new files
      sessions.set(path, { text, history });
      const edited = new Set(get().edited);
      if (text === originals.get(path)) edited.delete(path);
      else edited.add(path);
      if (edited.size !== get().edited.size) set({ edited });
    }

    /** Replace the files other than the open YAML; settles once the references are read. */
    async function replaceAssets(files: readonly InputFile[]): Promise<void> {
      settle();
      const file = get().file;
      if (!file) return;
      const assets = new Map(files.map((f) => [f.path, f.blob]));
      // The open YAML, and the scenes with unsaved edits, stay what the editor
      // holds, whatever `files` says, even gone from the disk.
      for (const path of [file.path, ...get().edited]) {
        const own = file.assets.get(path);
        if (own) assets.set(path, own);
      }
      setHandles(files);
      set({
        candidates: [...assets.keys()].filter(isYaml).sort(),
        folders: folders(assets.keys()),
      });
      const gen = ++generation;
      // No `previous`: an STL may have changed under the same path.
      const { file: next, pending } = derive(file.path, file.yaml.text, assets, file.runDir);
      set({ file: next });
      await load(gen, assets, pending);
    }

    /**
     * Derive the open file from its text: parse, model, outline, STL
     * resolution. STL meshes already loaded for the same reference are kept;
     * the others are loaded asynchronously.
     */
    function derive(
      path: string,
      text: string,
      assets: AssetFiles,
      runDir: string,
      previous?: OpenFile,
    ): { file: OpenFile; pending: Pending[] } {
      clearTimeout(sunTimer); // the pivots are turned below
      const start = performance.now();
      const yaml = loadYaml(text);
      const scene = buildSceneModel(yaml.doc);
      const outline = buildOutline(yaml.doc);
      // A file with an error says so already.
      const heliostats =
        yaml.doc.errors.length === 0
          ? readField(text, { doc: yaml.doc, model: scene }, previous?.field)
          : {};
      readingMs = performance.now() - start;
      const pending: Pending[] = [];
      /** Entry of each path: kept when already read, looked up otherwise. */
      const resolve = <T>(
        kind: Pending['kind'],
        refs: readonly string[],
        known: ReadonlyMap<string, AssetEntry<T>> | undefined,
      ): Map<string, AssetEntry<T>> => {
        const out = new Map<string, AssetEntry<T>>();
        for (const ref of refs) {
          const r = resolveAsset(assets, runDir, ref);
          if ('key' in r) {
            const before = known?.get(ref);
            const read = before?.status === 'ok' || before?.status === 'error';
            if (read && before.key === r.key) out.set(ref, before);
            else if (before?.status === 'loading')
              out.set(ref, before); // already on its way
            else {
              out.set(ref, { status: 'loading' });
              pending.push({ kind, ref, key: r.key });
            }
          } else {
            const { error, sameName } = r;
            out.set(ref, { status: 'missing', absolute: error === 'absolute', sameName });
          }
        }
        return out;
      };
      const file: OpenFile = {
        path,
        name: nameOf(path),
        yaml,
        outline,
        scene,
        ...heliostats,
        pivots: orientPivots(scene, get().sun),
        assets,
        runDir,
        stl: resolve('stl', stlPaths(scene), previous?.stl),
        images: resolve('images', normalMapPaths(scene), previous?.images),
        meshDiagnostics: previous?.meshDiagnostics ?? new Map(),
      };
      return { file, pending };
    }

    async function load(gen: number, assets: AssetFiles, pending: readonly Pending[]) {
      /** Set the entry of `ref`, if it is still wanted; false once another file is shown. */
      const put = (kind: Pending['kind'], ref: string, entry: StlEntry | ImageEntry): boolean => {
        const file = get().file;
        if (gen !== generation || !file) return false;
        // An edit may have removed the reference meanwhile.
        if (file[kind].get(ref)?.status === 'loading')
          set({ file: { ...file, [kind]: new Map<string, unknown>(file[kind]).set(ref, entry) } });
        return true;
      };
      for (const { kind, ref, key } of pending) {
        let entry: StlEntry | ImageEntry;
        try {
          const blob = assets.get(key);
          if (!blob) throw new Error(`${key} is no longer available`);
          const data = await (await readNow(key, blob)).arrayBuffer();
          entry =
            kind === 'stl'
              ? { status: 'ok', key, ...parseStl(data) }
              : { status: 'ok', key, warnings: readPpm(data).warnings };
        } catch (e) {
          entry = { status: 'error', key, message: e instanceof Error ? e.message : String(e) };
        }
        if (!put(kind, ref, entry)) return; // another file was opened meanwhile
      }
    }

    /** Show a file: its edited text if it was edited in this session, else its contents. */
    async function show(path: string, assets: AssetFiles, runDir: string): Promise<void> {
      const blob = assets.get(path);
      if (!blob) return;
      const read = sessions.get(path)?.text ?? (await readScene(path, await readNow(path, blob)));
      // What was typed meanwhile is the open scene's, not this one's.
      if (leaving) dropTyped();
      else settle();
      const session = sessions.get(path);
      const text = session?.text ?? read;
      if (!session) originals.set(path, text);
      const gen = ++generation;
      const { file, pending } = derive(path, text, assets, runDir);
      set((s) => ({
        file,
        loadCount: s.loadCount + 1,
        selection: null,
        group: NO_GROUP,
        picking: false,
        hostDiagnostics: [],
        history: session?.history ?? EMPTY_HISTORY,
        tree: { ...DEFAULT_TREE_VIEW, grouped: s.tree.grouped },
      }));
      leaving = false; // not once its STL files are read
      await load(gen, assets, pending);
    }

    /** Write and read what was typed since `file`, if anything waits. */
    function settle(): void {
      if (field) {
        const { write, timer } = field;
        clearTimeout(timer);
        field = null;
        write();
        // Nothing written when the value is back to the one of the file.
        const file = get().file;
        if (file) keepSession(file.path, file.yaml.text, get().history);
      }
      if (typed) update({ text: typed.text, history: get().history, applied: [] });
    }

    /** Forget what waits. */
    function dropTyped(): void {
      if (field) clearTimeout(field.timer);
      if (typed) clearTimeout(typed.timer);
      field = typed = null;
      set({ waiting: false });
    }

    /** Record what was typed; the scene is read again at the next pause. */
    function wait({ text, history, applied }: Applied): void {
      const file = get().file;
      if (!file) return;
      if (typed) clearTimeout(typed.timer);
      typed = {
        text,
        applied: [...(typed?.applied ?? []), ...applied],
        timer: setTimeout(settle, TYPING_PAUSE_MS),
      };
      set({ history, waiting: true });
      keepSession(file.path, text, history);
    }

    /**
     * Replace the open file's text after an edit, undo or redo: `applied` starts
     * from `currentText()`, what was typed and not read yet goes with it.
     */
    function update({ text, history, applied: last }: Applied): void {
      const before = get().file;
      if (!before) return;
      const applied = [...(typed?.applied ?? []), ...last];
      if (typed) clearTimeout(typed.timer);
      typed = null;
      const { file, pending } = derive(before.path, text, before.assets, before.runDir, before);
      const selection = get().selection;
      // Nodes opened or closed by hand are followed like the selection.
      const overrides = new Map<string, boolean>();
      for (const [id, open] of get().tree.overrides) {
        const next = mapSelection(before.outline, file.outline, id, applied);
        if (next !== null) overrides.set(next, open);
      }
      set((s) => ({
        tree: { ...s.tree, overrides },
        file,
        history,
        waiting: false,
        hostDiagnostics: [],
        editCount: s.editCount + 1,
        // Ids are usage paths: follow the selected node by its source text.
        ...(s.group.size > 0
          ? grouped(mapHeliostats(before, file, [...s.group], applied))
          : {
              selection:
                selection === null
                  ? null
                  : mapSelection(before.outline, file.outline, selection, applied),
            }),
        picking: s.picking && (file.field?.list.length ?? 0) > 1,
      }));
      keepSession(file.path, text, history);
      void load(generation, file.assets, pending);
    }

    /** Read what was typed, and the id that `id`, of the scene shown until then, has now. */
    function settledId(id: string | null): string | null {
      if (field) settle(); // a value: no id changes
      const before = get().file;
      if (!typed || !before) return id;
      const { applied } = typed;
      settle();
      const after = get().file;
      return id === null || !after
        ? null
        : mapSelection(before.outline, after.outline, id, applied);
    }

    /** Same, for heliostats. */
    function settledHeliostats(ids: readonly string[]): readonly string[] {
      if (field) settle();
      const before = get().file;
      if (!typed || !before) return ids;
      const { applied } = typed;
      settle();
      const after = get().file;
      return after ? mapHeliostats(before, after, ids, applied) : [];
    }

    /** State change selecting `id`: the tree opens down to it. */
    const selecting = (s: AppState, id: string | null) => ({
      selection: id,
      group: NO_GROUP,
      tree: s.file && id !== null ? openTo(s.tree, s.file.outline, id) : s.tree,
    });

    return {
      file: null,
      candidates: [],
      folders: [],
      runDirPinned: false,
      selection: null,
      group: NO_GROUP,
      picking: false,
      setPicking: (picking) => set({ picking }),
      hostDiagnostics: [],
      setHostDiagnostics: (hostDiagnostics) => set({ hostDiagnostics }),
      theme,
      setTheme: (theme) => set({ theme }),
      followTyping,
      setFollowTyping: (followTyping) => {
        settle();
        set({ followTyping });
      },
      sun: null,
      setSun: (sun, { typing = false } = {}) => {
        set({ sun });
        clearTimeout(sunTimer);
        if (typing && waits(turningMs)) sunTimer = setTimeout(turnPivots, TYPING_PAUSE_MS);
        else turnPivots();
      },
      revealTick: 0,
      history: EMPTY_HISTORY,
      editCount: 0,
      loadCount: 0,
      loading: 0,
      edited: new Set(),
      writable: new Set(),
      canReload: false,
      waiting: false,
      currentText,
      settle,
      writeTyped: (key, write) => {
        const file = get().file;
        if (!waits(readingMs) || !file) {
          write();
          return false;
        }
        if (field && field.key !== key) settle();
        if (field) clearTimeout(field.timer);
        field = { key, write, timer: setTimeout(settle, TYPING_PAUSE_MS) };
        // Unsaved already, for Save and for who closes the page.
        if (!leaving && !get().edited.has(file.path))
          set({ edited: new Set(get().edited).add(file.path) });
        return true;
      },
      openFiles: async (files, prefer, read) => {
        settle();
        const assets = new Map(files.map((f) => [f.path, f.blob]));
        origins = [{ folder: '', files, read }];
        setHandles(files);
        sessions.clear();
        originals.clear();
        notUtf8.clear();
        set({ edited: new Set() });
        const candidates = [...assets.keys()].filter(isYaml).sort();
        const path = prefer && assets.has(prefer) ? prefer : candidates[0];
        const runDirPinned = runDir !== undefined && 'host';
        set({ candidates, folders: folders(assets.keys()), runDirPinned });
        if (!path) return;
        leaving = true;
        try {
          await show(path, assets, runDir ?? defaultRunDir(path));
        } finally {
          leaving = false;
        }
      },
      switchTo: async (path) => {
        settle();
        const file = get().file;
        if (!file) return;
        await show(path, file.assets, get().runDirPinned ? file.runDir : defaultRunDir(path));
      },
      setAssets: async (files) => {
        origins = [{ folder: '', files }];
        await replaceAssets(files);
      },
      addAssets: async (files, read) => {
        const file = get().file;
        if (!file) return;
        origins = [...origins, { folder: dirname(file.path), files, read }];
        await replaceAssets(origins.flatMap((o) => placed(o.folder, o.files)));
      },
      save: async (overwrite = false) => {
        settle();
        const file = get().file;
        const handle = file && handles.get(file.path);
        if (!file || !handle) throw new Error('the file was not opened from a folder');
        const { path } = file;
        const { text } = file.yaml;
        // Before anything else, and even to overwrite.
        if (notUtf8.has(path))
          throw new Error('it is not valid UTF-8; convert it first, or its text would be damaged');
        await allowWriting(handle);
        if (!overwrite) {
          if (!(await sameBytes(await handle.getFile(), originals.get(path) ?? '')))
            return 'changed';
        }
        await writeText(handle, text);
        // Another project may have been opened meanwhile.
        if (handles.get(path) === handle) setBaseline(path, text);
        return 'saved';
      },
      reload: async (replace = false) => {
        const given = origins;
        const read = await Promise.all(
          given.map(async (o) => ({ ...o, files: o.read ? await o.read() : o.files })),
        );
        const files = read.flatMap((o) => placed(o.folder, o.files));
        const opened = get().file?.path;
        const texts = new Map<string, { text: string; blob: Blob }>();
        for (const f of files) {
          if (!originals.has(f.path)) continue;
          try {
            texts.set(f.path, { text: await readTextFile(f.blob), blob: f.blob });
          } catch (e) {
            if (f.path === opened) throw e; // another scene: read again when it is shown
          }
        }
        settle();
        const file = get().file;
        if (origins !== given || !file) return 'done'; // other files were opened meanwhile
        origins = read;
        // Other scenes seen before: read again when shown, unless they are edited.
        for (const [path, { text }] of texts) {
          if (path === file.path || text === originals.get(path) || get().edited.has(path))
            continue;
          sessions.delete(path);
          originals.delete(path);
        }
        const loaded = replaceAssets(files);
        const own = texts.get(file.path);
        const disk = own?.text;
        const changed = disk !== undefined && disk !== originals.get(file.path);
        const conflict = changed && get().edited.has(file.path) && !replace;
        if (changed && !conflict) {
          get().replaceText(disk, { label: 'Reload from the disk' });
          setBaseline(file.path, disk);
        }
        if (own && !conflict) await readScene(file.path, own.blob);
        await loaded;
        return conflict ? 'changed' : 'done';
      },
      setRunDir: async (dir) => {
        settle();
        const file = get().file;
        if (!file) return;
        set({ runDirPinned: 'user' });
        const gen = ++generation;
        const { file: next, pending } = derive(file.path, file.yaml.text, file.assets, dir);
        set({ file: next });
        await load(gen, file.assets, pending);
      },
      select: (id) => {
        const now = settledId(id);
        set((s) => selecting(s, now));
      },
      toggle: (id) => {
        const ids = heliostatsAt(get().file?.field?.list ?? [], id);
        const picked = new Set(pickedOf(get()));
        if (ids.length > 0)
          get().pick(ids, { mode: ids.every((i) => picked.has(i)) ? 'remove' : 'add' });
      },
      pick: (shown, { mode }) => {
        const ids = settledHeliostats(shown);
        const picked = new Set(pickedOf(get()));
        for (const id of ids) {
          if (mode === 'add') picked.add(id);
          else picked.delete(id);
        }
        if (ids.length === 0) return; // what is selected can be no heliostat: it stays
        const list = get().file?.field?.list ?? [];
        const next = list.filter((h) => picked.has(h.id)).map((h) => h.id);
        const [only] = next;
        set((s) => (next.length < 2 ? selecting(s, only ?? null) : grouped(next)));
      },
      tree: DEFAULT_TREE_VIEW,
      setTree: (tree) => set({ tree }),
      reveal: (id) => {
        const now = settledId(id);
        set((s) => ({ ...selecting(s, now), revealTick: s.revealTick + 1 }));
      },
      edit: (patches, { typing = false, ...options }) => {
        const waited = field !== null || (typed !== null && !typing);
        const before = currentText();
        if (before === null) return;
        if (waited) {
          // The patches start from the scene shown, older than the text: applied to
          // it, they would write in the wrong place. Not reached from the interface:
          // forms hide the YAML pane; leaving it, or a field, settles (YamlEditor,
          // PropertiesPanel); the menus that add an item settle first.
          settle();
          return;
        }
        const r = record(get().history, before, patches, options);
        if (r.text === before) return;
        if (typing && waits(readingMs)) wait(r);
        else update(r);
      },
      replaceText: (text, options) => {
        settle();
        const file = get().file;
        if (!file) return;
        const patch = diffPatch(file.yaml.text, text);
        if (patch) get().edit([patch], options);
      },
      markSaved: () => {
        const file = get().file;
        const text = currentText();
        if (file && text !== null) setBaseline(file.path, text);
      },
      undo: () => {
        const text = currentText();
        const r = text === null ? null : undoStep(get().history, text);
        if (r) update(r);
      },
      redo: () => {
        const text = currentText();
        const r = text === null ? null : redoStep(get().history, text);
        if (r) update(r);
      },
      reportMeshDiagnostics: (objectId, diagnostics) => {
        // Batched: every mesh of a large field reports in the same commit, so
        // apply them in one update (one map copy) instead of one per instance.
        pendingMeshReports.set(objectId, diagnostics);
        if (flushScheduled) return;
        flushScheduled = true;
        queueMicrotask(() => {
          flushScheduled = false;
          const reports = [...pendingMeshReports];
          pendingMeshReports.clear();
          const file = get().file;
          if (!file) return;
          let meshDiagnostics: Map<string, readonly Diagnostic[]> | undefined;
          for (const [id, list] of reports) {
            const before = (meshDiagnostics ?? file.meshDiagnostics).get(id) ?? [];
            const same =
              before.length === list.length &&
              before.every((d, i) => d.message === list[i]?.message);
            if (same) continue;
            meshDiagnostics ??= new Map(file.meshDiagnostics);
            if (list.length > 0) meshDiagnostics.set(id, list);
            else meshDiagnostics.delete(id);
          }
          if (meshDiagnostics) set({ file: { ...file, meshDiagnostics } });
        });
      },
    };
  });
}

const joinPath = (dir: string, ref: string) => (dir ? `${dir}/${ref}` : ref);

/** Diagnostics of the files the scene refers to: missing, unreadable, or read otherwise. */
function assetDiagnostics<T>(
  file: OpenFile,
  what: string,
  spec: string,
  entries: ReadonlyMap<string, AssetEntry<T>>,
  warningsOf: (entry: T, ref: string) => readonly string[],
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [ref, e] of entries) {
    if (e.status === 'missing') {
      const where = e.absolute
        ? 'absolute paths cannot be mapped to the opened files'
        : `looked for "${joinPath(file.runDir, ref)}"; like Solstice, relative paths ` +
          'are resolved from the run folder (its working directory)';
      const hint =
        e.sameName.length > 0 ? ` A file with that name was opened: ${e.sameName.join(', ')}.` : '';
      out.push({
        severity: 'warning',
        message: `${what} not found: "${ref}" (${where}).${hint}`,
        spec,
      });
    } else if (e.status === 'error') {
      out.push({ severity: 'error', message: `${what} "${ref}": ${e.message}`, spec });
    } else if (e.status === 'ok') {
      for (const message of warningsOf(e, ref)) out.push({ severity: 'warning', message, spec });
    }
  }
  return out;
}

/** spec: solstice-format.md#stl */
const stlDiagnostics = (file: OpenFile) =>
  assetDiagnostics(file, 'STL', 'stl', file.stl, (e, ref) =>
    e.binary
      ? [`STL "${ref}" is binary; Solstice documents ASCII STL only (OPEN_QUESTIONS Q10).`]
      : [],
  );

/** spec: solstice-format.md#normal-map */
const imageDiagnostics = (file: OpenFile) =>
  assetDiagnostics(file, 'PPM', 'normal-map', file.images, (e, ref) =>
    e.warnings.map((w) => `PPM "${ref}": ${w}.`),
  );

/** Mesh diagnostics, once each: template instances repeat the same messages. */
function meshDiagnostics(file: OpenFile): Diagnostic[] {
  const seen = new Set<string>();
  const out: Diagnostic[] = [];
  for (const list of file.meshDiagnostics.values()) {
    for (const d of list) {
      const key = `${d.severity}|${d.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(d);
    }
  }
  return out;
}

/** The states of ADR 0010 are in comments: nothing else would say that they are damaged. */
const NO_GROUP: ReadonlySet<string> = new Set();

/** State change selecting heliostats together; one alone is a node like another. */
const grouped = (ids: readonly string[]): Pick<AppState, 'selection' | 'group'> =>
  ids.length < 2
    ? { selection: ids[0] ?? null, group: NO_GROUP }
    : { selection: null, group: new Set(ids) };

/** What the views show as selected. */
export const selectedOf = (s: AppState): string | null | ReadonlySet<string> =>
  s.group.size > 0 ? s.group : s.selection;

/** The heliostats selected: several, or the one that holds the node selected. */
export function pickedOf({ file, group, selection }: AppState): string[] {
  if (group.size > 0) return [...group];
  const list = file?.field?.list ?? [];
  const holder =
    selection === null ? undefined : holderIn(new Set(list.map((h) => h.id)), selection);
  return holder === undefined ? [] : [holder];
}

const fieldDiagnostics = ({ fieldError }: OpenFile): Diagnostic[] =>
  fieldError === undefined
    ? []
    : [
        {
          severity: 'warning',
          message: `The heliostats that are off cannot be turned on again. ${fieldError}`,
        },
      ];

export function allDiagnostics(file: OpenFile): Diagnostic[] {
  return [
    ...file.yaml.diagnostics,
    ...file.scene.diagnostics,
    ...file.pivots.diagnostics,
    ...fieldDiagnostics(file),
    ...stlDiagnostics(file),
    ...imageDiagnostics(file),
    ...meshDiagnostics(file),
  ];
}
