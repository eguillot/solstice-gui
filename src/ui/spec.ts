import { specHref, useEditorOptions } from '../app/options';

/** Link to `anchor` in docs/solstice-format.md, at the editor's `specUrl` (ADR 0006). */
export function useSpecLink(): (anchor: string) => string {
  const { specUrl } = useEditorOptions();
  return (anchor) => specHref(specUrl, anchor);
}
