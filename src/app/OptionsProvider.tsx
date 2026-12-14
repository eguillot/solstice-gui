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
  const { specUrl, guardUnsaved, toolbar, panes } = options ?? {};
  const { open, example, export: exp } = toolbar ?? {};
  const { tree, properties, view3d, yaml } = panes ?? {};
  const value = useMemo(
    () =>
      resolveOptions({
        specUrl,
        guardUnsaved,
        toolbar: { open, example, export: exp },
        panes: { tree, properties, view3d, yaml },
      }),
    [specUrl, guardUnsaved, open, example, exp, tree, properties, view3d, yaml],
  );
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}
