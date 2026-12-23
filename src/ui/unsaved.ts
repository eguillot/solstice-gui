import { useEffect } from 'react';

/**
 * Ask before opening other files drops unsaved edits (the store keeps edits
 * only while the files stay open). True when there is nothing to lose, or
 * when `guard` is off (option `guardUnsaved: false`: the host keeps the files).
 */
export function confirmDiscard(edited: ReadonlySet<string>, guard = true): boolean {
  if (edited.size === 0 || !guard) return true;
  const names = [...edited].join(', ');
  return window.confirm(
    `Discard the unsaved changes to ${names}? Save or Export first to keep them.`,
  );
}

/** Warn before leaving the page while edits are unsaved (unless `guard` is off). */
export function useUnsavedWarning(dirty: boolean, guard = true): void {
  useEffect(() => {
    if (!dirty || !guard) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, guard]);
}

/** Inputs, selects and editable content keep their own undo keys. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
