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
}

export const DEFAULT_OPTIONS: EditorOptions = {
  specUrl: 'https://github.com/eguillot/solstice-gui/blob/main/docs/solstice-format.md',
  guardUnsaved: true,
};

/** What a host passes: any option, left out or undefined for the default. */
export type EditorOptionsInput = { [K in keyof EditorOptions]?: EditorOptions[K] | undefined };

/** The defaults overridden by `options` (undefined entries keep the default). */
export function resolveOptions(options: EditorOptionsInput = {}): EditorOptions {
  const out: EditorOptions = { ...DEFAULT_OPTIONS };
  for (const [k, v] of Object.entries(options) as [keyof EditorOptions, never][]) {
    if (v !== undefined) out[k] = v;
  }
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
