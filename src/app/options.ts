import { createContext, useContext } from 'react';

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
   * Toolbar buttons that read or write files. Off by default: an embedding
   * host owns the files (`setYaml`, `setAssets`, `onChange`); the standalone
   * app turns them all on. `open` also covers dropping files on the editor.
   */
  toolbar: ToolbarButtons;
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
  /** Load example. */
  example: boolean;
  /** Export (download the YAML). */
  export: boolean;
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
  toolbar: { open: false, example: false, export: false },
  panes: { tree: true, properties: true, view3d: true, yaml: true },
};

/** Every file button on: the standalone app. */
export const ALL_BUTTONS: ToolbarButtons = { open: true, example: true, export: true };

/** The defaults overridden by `options` (undefined entries keep the default). */
export function resolveOptions(options: EditorOptionsInput = {}): EditorOptions {
  return {
    specUrl: options.specUrl ?? DEFAULT_OPTIONS.specUrl,
    guardUnsaved: options.guardUnsaved ?? DEFAULT_OPTIONS.guardUnsaved,
    toolbar: flags(DEFAULT_OPTIONS.toolbar, options.toolbar),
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
