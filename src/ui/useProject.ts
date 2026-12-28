import { useEffect, useRef, useState, type RefObject } from 'react';
import { useEditorOptions } from '../app/options';
import { whileLoading } from '../app/loading';
import { isYaml } from '../app/store';
import { useAppStoreApi } from '../app/storeContext';
import type { FileSource } from '../io/project';
import { isSaveKey } from './keys';
import { confirmDiscard } from './unsaved';

export interface Project {
  /**
   * Open files, picked or dropped. With a scene among them, they replace the
   * open ones (after asking when edits would be lost). Without, they are
   * added next to the open scene: the STL and PPM files it was missing.
   */
  open: (source: FileSource | null | Promise<FileSource | null>) => Promise<void>;
  /** Write the open scene to its file, after asking when it changed on the disk. */
  save: () => Promise<void>;
  /** Read the folder again, after asking when that would replace unsaved edits. */
  reload: () => Promise<void>;
  /** Why the last action failed. */
  error: string | null;
}

/** Opening, saving and reading again the files of the project (ADR 0008). */
export function useProject(): Project {
  const store = useAppStoreApi();
  const { guardUnsaved } = useEditorOptions();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  /** One action at a time: a second press while the first one runs does nothing. */
  const run = async (failed: string, action: () => Promise<string | undefined>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      setError((await action()) ?? null);
    } catch (e) {
      setError(`${failed}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy.current = false;
    }
  };
  const name = () => store.getState().file?.name ?? '';

  return {
    error,
    open: (given) =>
      run('These files could not be read', async () => {
        const source = await given;
        if (!source || source.files.length === 0) return undefined;
        const { file, edited, openFiles, addAssets } = store.getState();
        if (source.files.some((f) => isYaml(f.path))) {
          if (confirmDiscard(edited, guardUnsaved))
            await whileLoading(store, () => openFiles(source.files, undefined, source.read));
        } else if (file) await whileLoading(store, () => addAssets(source.files, source.read));
        else return 'No .yaml scene among these files.';
        return undefined;
      }),
    save: () =>
      run(`${name()} could not be saved`, async () => {
        const { save } = store.getState();
        if ((await save()) !== 'changed') return undefined;
        const overwrite = window.confirm(
          `${name()} changed on the disk since it was opened. Overwrite it with your version? ` +
            'Cancel, then Reload, to get the one on the disk.',
        );
        if (overwrite) await save(true);
        return undefined;
      }),
    reload: () =>
      run('The folder could not be read again', async () => {
        const { reload } = store.getState();
        if ((await whileLoading(store, () => reload())) !== 'changed') return undefined;
        const replace = window.confirm(
          `${name()} changed on the disk, and you have unsaved changes. ` +
            'Replace them with the version on the disk? Undo brings them back.',
        );
        if (replace) await whileLoading(store, () => reload(true));
        return undefined;
      }),
  };
}

/**
 * Mod+S saves the open scene when it has unsaved edits, from anywhere in the
 * editor, or from the page itself: a control that goes away leaves it the focus.
 */
export function useSaveKey(editor: RefObject<HTMLElement | null>, save: () => Promise<void>): void {
  const store = useAppStoreApi();
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { file, writable, edited } = store.getState();
      if (!file || !writable.has(file.path) || !isSaveKey(e)) return;
      if (e.target !== document.body && !editor.current?.contains(e.target as Node)) return;
      e.preventDefault(); // not the browser's "Save page"
      if (edited.has(file.path)) void latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [store, editor]);
}
