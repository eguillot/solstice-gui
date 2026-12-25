import { createContext, useContext } from 'react';
import type { InputFile } from './store';

/**
 * Options of one editor instance (ADR 0006, docs/EMBEDDING.md): what a host
 * page states instead of the editor reaching for fixed URLs or globals.
 * The standalone app uses the defaults.
 */
export interface EditorOptions {
  /**
   * Base URL of docs/solstice-format.md for the spec links of diagnostics
   * and forms (`#anchor` is appended). A host may point it at its own copy,
   * or at a pinned version.
   */
  specUrl: string;
  /**
   * Guard unsaved edits with the browser: `window.confirm` before discarding
   * them, a `beforeunload` warning when leaving the page. A host that keeps
   * the files itself turns it off.
   */
  guardUnsaved: boolean;
  /**
   * Parts of the toolbar that a host has its own version of: file buttons,
   * name, layout switch. Off by default: an embedding host owns the files
   * (`setYaml`, `setAssets`, `onChange`) and the page; the standalone app
   * turns them all on. `open` also covers dropping files on the editor.
   */
  toolbar: ToolbarButtons;
  /** Scenes of the _Load example_ menu, shown when there are any. None by default. */
  examples: readonly Example[];
  /**
   * Panes shown. All on by default. A host that edits the YAML text in its
   * own editor turns `yaml` off and syncs through `onChange` / `setYaml`.
   */
  panes: Panes;
}

export interface Panes {
  /** Outline tree of the scene. */
  tree: boolean;
  /** Properties form of the selected node. */
  properties: boolean;
  /** 3D view (three.js is not even loaded when off). */
  view3d: boolean;
  /** YAML text editor (CodeMirror). */
  yaml: boolean;
}

export interface ToolbarButtons {
  /** Open files…, Open folder…, drag and drop, and Save and Reload (ADR 0008). */
  open: boolean;
  /** Export (download the YAML). */
  export: boolean;
  /** The editor's name. */
  title: boolean;
  /**
   * The Text/Both/3D switch at every size. When off, it is still shown where
   * the panes do not fit side by side (a phone): it is then the only way from
   * the 3D view to the tree.
   */
  focus: boolean;
  /** The menu to choose the colours: system, day or night (`theme` of `mount`). */
  theme: boolean;
}

/** A scene of the _Load example_ menu, read when chosen. */
export interface Example {
  id: string;
  title: string;
  load: () => Promise<InputFile[]>;
}

/** What a host passes: any option, left out or undefined for the default. */
export type EditorOptionsInput = {
  [K in keyof Omit<EditorOptions, 'toolbar' | 'panes'>]?: EditorOptions[K] | undefined;
} & {
  toolbar?: Flags<ToolbarButtons> | undefined;
  panes?: Flags<Panes> | undefined;
};
type Flags<T> = { [K in keyof T]?: boolean | undefined };

/**
 * Version of the spec linked by default: the commit a build was made from
 * (vite.config.ts), so an editor bundled by a host links to the spec it
 * implements; `main` in development and tests.
 */
export const SPEC_REF: string =
  typeof __SOLSTICE_GUI_COMMIT__ === 'string' ? __SOLSTICE_GUI_COMMIT__ : 'main';

export const DEFAULT_OPTIONS: EditorOptions = {
  specUrl: `https://github.com/eguillot/solstice-gui/blob/${SPEC_REF}/docs/solstice-format.md`,
  guardUnsaved: true,
  toolbar: { open: false, export: false, title: false, focus: false, theme: false },
  examples: [],
  panes: { tree: true, properties: true, view3d: true, yaml: true },
};

/** Everything on: the standalone app. */
export const ALL_BUTTONS: ToolbarButtons = {
  open: true,
  export: true,
  title: true,
  focus: true,
  theme: true,
};

/** The defaults overridden by `options` (undefined entries keep the default). */
export function resolveOptions(options: EditorOptionsInput = {}): EditorOptions {
  return {
    specUrl: options.specUrl ?? DEFAULT_OPTIONS.specUrl,
    guardUnsaved: options.guardUnsaved ?? DEFAULT_OPTIONS.guardUnsaved,
    toolbar: flags(DEFAULT_OPTIONS.toolbar, options.toolbar),
    examples: options.examples ?? DEFAULT_OPTIONS.examples,
    panes: flags(DEFAULT_OPTIONS.panes, options.panes),
  };
}

/** `defaults` with each boolean of `given` applied (others ignored). */
function flags<T extends object>(defaults: T, given: Flags<T> | undefined): T {
  const out = { ...defaults };
  for (const [k, v] of Object.entries(given ?? {}))
    if (typeof v === 'boolean' && k in defaults) (out as Record<string, boolean>)[k] = v;
  return out;
}

export const OptionsContext = createContext<EditorOptions>(DEFAULT_OPTIONS);

/** The options of the enclosing editor (the defaults outside an `OptionsProvider`). */
export function useEditorOptions(): EditorOptions {
  return useContext(OptionsContext);
}

/** Link to `anchor` in the spec, from `specUrl` (a trailing `#…` is replaced). */
export function specHref(specUrl: string, anchor: string): string {
  return `${specUrl.replace(/#.*$/, '')}#${anchor}`;
}
