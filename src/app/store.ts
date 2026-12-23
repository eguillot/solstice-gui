import { createStore, type StoreApi } from 'zustand/vanilla';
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
import { diffPatch, type Patch } from '../edit/patch';
import { mapSelection } from '../edit/selection';
import { readTextFile } from '../io/files';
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
  | { status: 'error'; message: string };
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
}

export interface AppState {
  file: OpenFile | null;
  /** YAML files available among the opened files (folder with several scenes). */
  candidates: string[];
  /** Folders of the opened files, candidates for the run folder. */
  folders: string[];
  /** True once the user chose "Run from": kept when switching scenes. */
  runDirPinned: boolean;
  selection: string | null;
  /**
   * Sun direction of the run (spec: solstice-format.md#sun): not in the
   * file, `solstice -D azimuth,elevation`. Unset until chosen; kept when
   * another scene is opened.
   */
  sun: SunAngles | null;
  setSun: (sun: SunAngles | null) => void;
  /**
   * Open a set of files; the YAML shown is `prefer` or the first one found.
   * `runDir`, when given, is pinned (a host's project root); otherwise the
   * run folder is the YAML's folder.
   */
  openFiles: (files: InputFile[], prefer?: string, runDir?: string) => Promise<void>;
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
  addAssets: (files: InputFile[]) => Promise<void>;
  /** Pin the run folder and re-resolve the STL paths. */
  setRunDir: (dir: string) => Promise<void>;
  /** Select a node; the tree opens down to it. */
  select: (id: string | null) => void;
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
  /**
   * Paths of the opened files whose text differs from the file read (unsaved
   * edits). Opening other files discards them: the UI asks first.
   */
  edited: ReadonlySet<string>;
  /** Apply text patches to the open file as one undoable step (or merged into the last). */
  edit: (patches: readonly Patch[], options: EditOptions) => void;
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

/**
 * A new, independent editor state. One per editor instance (ADR 0006): nothing
 * lives at module level, so several editors can share a page and an unmounted
 * one leaves nothing behind. Components reach it through `StoreProvider`.
 */
export function createAppStore(): AppStore {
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
      const yaml = loadYaml(text);
      const scene = buildSceneModel(yaml.doc);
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
            if (before?.status === 'ok' && before.key === r.key) out.set(ref, before);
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
        outline: buildOutline(yaml.doc),
        scene,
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
          const data = await blob.arrayBuffer();
          entry =
            kind === 'stl'
              ? { status: 'ok', key, ...parseStl(data) }
              : { status: 'ok', key, warnings: readPpm(data).warnings };
        } catch (e) {
          entry = { status: 'error', message: e instanceof Error ? e.message : String(e) };
        }
        if (!put(kind, ref, entry)) return; // another file was opened meanwhile
      }
    }

    /** Show a file: its edited text if it was edited in this session, else its contents. */
    async function show(path: string, assets: AssetFiles, runDir: string): Promise<void> {
      const blob = assets.get(path);
      if (!blob) return;
      const session = sessions.get(path);
      const text = session?.text ?? (await readTextFile(blob));
      if (!originals.has(path)) originals.set(path, text);
      const gen = ++generation;
      const { file, pending } = derive(path, text, assets, runDir);
      set((s) => ({
        file,
        selection: null,
        history: session?.history ?? EMPTY_HISTORY,
        tree: { ...DEFAULT_TREE_VIEW, grouped: s.tree.grouped },
      }));
      await load(gen, assets, pending);
    }

    /** Replace the open file's text after an edit, undo or redo. */
    function update({ text, history, applied }: Applied): void {
      const before = get().file;
      if (!before) return;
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
        editCount: s.editCount + 1,
        // Ids are usage paths: follow the selected node by its source text.
        selection:
          selection === null
            ? null
            : mapSelection(before.outline, file.outline, selection, applied),
      }));
      sessions.set(file.path, { text, history });
      const edited = new Set(get().edited);
      if (text === originals.get(file.path)) edited.delete(file.path);
      else edited.add(file.path);
      if (edited.size !== get().edited.size) set({ edited });
      void load(generation, file.assets, pending);
    }

    /** State change selecting `id`: the tree opens down to it. */
    const selecting = (s: AppState, id: string | null) => ({
      selection: id,
      tree: s.file && id !== null ? openTo(s.tree, s.file.outline, id) : s.tree,
    });

    return {
      file: null,
      candidates: [],
      folders: [],
      runDirPinned: false,
      selection: null,
      sun: null,
      setSun: (sun) => {
        const file = get().file;
        set({ sun, file: file && { ...file, pivots: orientPivots(file.scene, sun) } });
      },
      revealTick: 0,
      history: EMPTY_HISTORY,
      editCount: 0,
      edited: new Set(),
      openFiles: async (files, prefer, runDir) => {
        const assets = new Map(files.map((f) => [f.path, f.blob]));
        sessions.clear();
        originals.clear();
        set({ edited: new Set() });
        const candidates = [...assets.keys()].filter(isYaml).sort();
        const path = prefer && assets.has(prefer) ? prefer : candidates[0];
        const pinned = runDir !== undefined;
        set({ candidates, folders: folders(assets.keys()), runDirPinned: pinned });
        if (path) await show(path, assets, pinned ? runDir : defaultRunDir(path));
      },
      switchTo: async (path) => {
        const file = get().file;
        if (!file) return;
        await show(path, file.assets, get().runDirPinned ? file.runDir : defaultRunDir(path));
      },
      setAssets: async (files) => {
        const file = get().file;
        if (!file) return;
        const assets = new Map(files.map((f) => [f.path, f.blob]));
        // The open YAML stays what the editor holds, whatever `files` says.
        const own = file.assets.get(file.path);
        if (own) assets.set(file.path, own);
        set({
          candidates: [...assets.keys()].filter(isYaml).sort(),
          folders: folders(assets.keys()),
        });
        const gen = ++generation;
        // No `previous`: an STL may have changed under the same path.
        const { file: next, pending } = derive(file.path, file.yaml.text, assets, file.runDir);
        set({ file: next });
        await load(gen, assets, pending);
      },
      addAssets: async (files) => {
        const file = get().file;
        if (!file) return;
        const folder = dirname(file.path);
        const added = files.map((f) => ({ ...f, path: folder ? `${folder}/${f.path}` : f.path }));
        const kept = [...file.assets].map(([path, blob]) => ({ path, blob }));
        await get().setAssets([...kept, ...added]);
      },
      setRunDir: async (dir) => {
        const file = get().file;
        if (!file) return;
        set({ runDirPinned: true });
        const gen = ++generation;
        const { file: next, pending } = derive(file.path, file.yaml.text, file.assets, dir);
        set({ file: next });
        await load(gen, file.assets, pending);
      },
      select: (id) => set((s) => selecting(s, id)),
      tree: DEFAULT_TREE_VIEW,
      setTree: (tree) => set({ tree }),
      reveal: (id) => set((s) => ({ ...selecting(s, id), revealTick: s.revealTick + 1 })),
      edit: (patches, options) => {
        const file = get().file;
        if (!file) return;
        const r = record(get().history, file.yaml.text, patches, options);
        if (r.text !== file.yaml.text) update(r);
      },
      replaceText: (text, options) => {
        const file = get().file;
        if (!file) return;
        const patch = diffPatch(file.yaml.text, text);
        if (patch) get().edit([patch], options);
      },
      markSaved: () => {
        const file = get().file;
        if (!file) return;
        originals.set(file.path, file.yaml.text);
        if (get().edited.has(file.path)) {
          const edited = new Set(get().edited);
          edited.delete(file.path);
          set({ edited });
        }
      },
      undo: () => {
        const file = get().file;
        const r = file && undoStep(get().history, file.yaml.text);
        if (r) update(r);
      },
      redo: () => {
        const file = get().file;
        const r = file && redoStep(get().history, file.yaml.text);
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

export function allDiagnostics(file: OpenFile): Diagnostic[] {
  return [
    ...file.yaml.diagnostics,
    ...file.scene.diagnostics,
    ...file.pivots.diagnostics,
    ...stlDiagnostics(file),
    ...imageDiagnostics(file),
    ...meshDiagnostics(file),
  ];
}
