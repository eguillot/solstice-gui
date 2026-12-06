import { create } from 'zustand';
import { buildOutline, type OutlineNode } from '../model/outline';
import { loadYaml, type LoadedYaml } from '../yaml/load';

export interface OpenFile {
  name: string;
  yaml: LoadedYaml;
  outline: OutlineNode[];
}

interface AppState {
  file: OpenFile | null;
  selection: string | null;
  openText: (name: string, text: string) => void;
  select: (id: string | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  file: null,
  selection: null,
  openText: (name, text) => {
    const yaml = loadYaml(text);
    set({ file: { name, yaml, outline: buildOutline(yaml.doc) }, selection: null });
  },
  select: (id) => set({ selection: id }),
}));
