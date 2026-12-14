import { useEffect } from 'react';

/**
 * Ask before opening other files drops unsaved edits (the store keeps edits
 * only while the files stay open). True when there is nothing to lose.
 */
export function confirmDiscard(edited: ReadonlySet<string>): boolean {
  if (edited.size === 0) return true;
  const names = [...edited].join(', ');
  return window.confirm(`Discard the unsaved changes to ${names}? Use Export first to keep them.`);
}

/** Warn before leaving the page while edits are unsaved. */
export function useUnsavedWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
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
