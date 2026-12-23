import { useState } from 'react';
import { useEditorOptions } from '../app/options';
import { isYaml, type InputFile } from '../app/store';
import { useAppStore } from '../app/storeContext';
import { confirmDiscard } from './unsaved';

export interface Opener {
  /**
   * Open files, picked or dropped. With a scene among them, they replace the
   * open ones (after asking when edits would be lost). Without, they are
   * added next to the open scene: the STL and PPM files it was missing.
   */
  open: (files: InputFile[] | Promise<InputFile[]>) => Promise<void>;
  /** Why the last files could not be opened. */
  error: string | null;
}

export function useOpener(): Opener {
  const openFiles = useAppStore((s) => s.openFiles);
  const addAssets = useAppStore((s) => s.addAssets);
  const hasFile = useAppStore((s) => s.file !== null);
  const edited = useAppStore((s) => s.edited);
  const { guardUnsaved } = useEditorOptions();
  const [error, setError] = useState<string | null>(null);
  return {
    error,
    open: async (given) => {
      try {
        const files = await given;
        if (files.length === 0) return;
        setError(null);
        if (files.some((f) => isYaml(f.path))) {
          if (confirmDiscard(edited, guardUnsaved)) await openFiles(files);
        } else if (hasFile) await addAssets(files);
        else setError('No .yaml scene among these files.');
      } catch (e) {
        setError(`These files could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  };
}
