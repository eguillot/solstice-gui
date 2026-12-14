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
  const { specUrl, guardUnsaved, toolbar } = options ?? {};
  const { open, example, export: exp } = toolbar ?? {};
  const value = useMemo(
    () => resolveOptions({ specUrl, guardUnsaved, toolbar: { open, example, export: exp } }),
    [specUrl, guardUnsaved, open, example, exp],
  );
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}
