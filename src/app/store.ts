import { create } from 'zustand';
import type { Mesh } from '../geometry/mesh';
import { parseStl } from '../geometry/stl';
import { resolveAsset, type AssetFiles } from '../io/assets';
import { readTextFile } from '../io/files';
import { buildOutline, type OutlineNode } from '../model/outline';
import { buildSceneModel, stlPaths, type SceneModel } from '../model/scene';
import { loadYaml, type LoadedYaml } from '../yaml/load';
import type { Diagnostic } from '../yaml/types';

export type StlEntry =
  | { status: 'loading' }
  | { status: 'ok'; mesh: Mesh; binary: boolean; how: 'path' | 'name'; key: string }
  | { status: 'missing' }
  | { status: 'error'; message: string };

export interface OpenFile {
  /** Path of the YAML among the opened files (e.g. `plant/scene.yaml`). */
  path: string;
  name: string;
  yaml: LoadedYaml;
  outline: OutlineNode[];
  scene: SceneModel;
  assets: AssetFiles;
  /** STL meshes by path as written in the YAML. */
  stl: ReadonlyMap<string, StlEntry>;
}

export interface InputFile {
  path: string;
  blob: Blob;
}

interface AppState {
  file: OpenFile | null;
  /** YAML files available among the opened files (folder with several scenes). */
  candidates: string[];
  selection: string | null;
  /** Open a set of files; the YAML shown is `prefer` or the first one found. */
  openFiles: (files: InputFile[], prefer?: string) => Promise<void>;
  /** Switch to another YAML among the already opened files. */
  switchTo: (path: string) => Promise<void>;
  select: (id: string | null) => void;
}

const isYaml = (p: string) => /\.ya?ml$/i.test(p);
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

let generation = 0;

export const useAppStore = create<AppState>((set, get) => {
  async function show(path: string, assets: AssetFiles): Promise<void> {
    const blob = assets.get(path);
    if (!blob) return;
    const yaml = loadYaml(await readTextFile(blob));
    const scene = buildSceneModel(yaml.doc);
    const refs = stlPaths(scene);
    const stl = new Map<string, StlEntry>();
    const pending: [string, string][] = [];
    for (const ref of refs) {
      const r = resolveAsset(assets, path, ref);
      if (r.key) {
        stl.set(ref, { status: 'loading' });
        pending.push([ref, r.key]);
      } else stl.set(ref, { status: 'missing' });
    }
    const gen = ++generation;
    set({
      file: { path, name: nameOf(path), yaml, outline: buildOutline(yaml.doc), scene, assets, stl },
      selection: null,
    });

    for (const [ref, key] of pending) {
      const how = resolveAsset(assets, path, ref).how ?? 'path';
      let entry: StlEntry;
      try {
        const blob = assets.get(key);
        if (!blob) throw new Error(`${key} is no longer available`);
        const { mesh, binary } = parseStl(await blob.arrayBuffer());
        entry = { status: 'ok', mesh, binary, how, key };
      } catch (e) {
        entry = { status: 'error', message: e instanceof Error ? e.message : String(e) };
      }
      const file = get().file;
      if (gen !== generation || !file) return; // another file was opened meanwhile
      set({ file: { ...file, stl: new Map(file.stl).set(ref, entry) } });
    }
  }

  return {
    file: null,
    candidates: [],
    selection: null,
    openFiles: async (files, prefer) => {
      const assets = new Map(files.map((f) => [f.path, f.blob]));
      const candidates = [...assets.keys()].filter(isYaml).sort();
      const path = prefer && assets.has(prefer) ? prefer : candidates[0];
      set({ candidates });
      if (path) await show(path, assets);
    },
    switchTo: async (path) => {
      const assets = get().file?.assets;
      if (assets) await show(path, assets);
    },
    select: (id) => set({ selection: id }),
  };
});

/** STL diagnostics. spec: solstice-format.md#stl */
function stlDiagnostics(file: OpenFile): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [ref, e] of file.stl) {
    if (e.status === 'missing') {
      out.push({
        severity: 'warning',
        message: `STL not found: "${ref}". Open the folder that contains the scene and its meshes (paths are resolved from the YAML's folder).`,
        spec: 'stl',
      });
    } else if (e.status === 'error') {
      out.push({ severity: 'error', message: `STL "${ref}": ${e.message}`, spec: 'stl' });
    } else if (e.status === 'ok') {
      if (e.binary) {
        out.push({
          severity: 'warning',
          message: `STL "${ref}" is binary; Solstice documents ASCII STL only (OPEN_QUESTIONS Q10).`,
          spec: 'stl',
        });
      }
      if (e.how === 'name') {
        out.push({
          severity: 'info',
          message: `STL "${ref}" matched by file name only (${e.key}).`,
          spec: 'stl',
        });
      }
    }
  }
  return out;
}

export function allDiagnostics(file: OpenFile): Diagnostic[] {
  return [...file.yaml.diagnostics, ...file.scene.diagnostics, ...stlDiagnostics(file)];
}
