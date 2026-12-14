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
  const specUrl = options?.specUrl;
  const guardUnsaved = options?.guardUnsaved;
  const value = useMemo(() => resolveOptions({ specUrl, guardUnsaved }), [specUrl, guardUnsaved]);
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}
