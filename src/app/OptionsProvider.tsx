import { useMemo, type ReactNode } from 'react';
import { OptionsContext, resolveOptions, type EditorOptionsInput } from './options';

/** Gives the editor below it its options (ADR 0006), the defaults filling the gaps. */
export function OptionsProvider({
  options,
  children,
}: {
  options?: EditorOptionsInput;
  children: ReactNode;
}) {
  const { specUrl, guardUnsaved, toolbar, examples, panes } = options ?? {};
  const { open, export: exp, title, focus, theme } = toolbar ?? {};
  const { tree, properties, view3d, yaml } = panes ?? {};
  const value = useMemo(
    () =>
      resolveOptions({
        specUrl,
        guardUnsaved,
        toolbar: { open, export: exp, title, focus, theme },
        examples,
        panes: { tree, properties, view3d, yaml },
      }),
    [
      specUrl,
      guardUnsaved,
      open,
      exp,
      title,
      focus,
      theme,
      examples,
      tree,
      properties,
      view3d,
      yaml,
    ],
  );
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}
