import { useState } from 'react';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { anchorError, renameAnchor } from '../edit/anchors';

/**
 * The anchor `&name` of the node `id`, renamed with all its aliases as one
 * undo step. Applied on Enter or on leaving the field, not as typed: the
 * names in between could be taken, and each one would rewrite every alias.
 */
export function AnchorField({ id, name, locked }: { id: string; name: string; locked?: string }) {
  const store = useAppStoreApi();
  const doc = useAppStore((s) => s.file?.yaml.doc);
  const [draft, setDraft] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const value = draft ?? name;
  const error =
    draft === null || !doc || draft.trim() === name ? undefined : anchorError(doc, draft.trim());
  const shown = error ?? failure;

  const apply = () => {
    const current = store.getState().file?.yaml;
    if (draft === null || error || !current) return;
    const next = draft.trim();
    try {
      const patches = renameAnchor(current.text, current.doc, id, next);
      if (patches.length > 0) {
        store.getState().edit(patches, { label: `Rename &${name} to &${next}` });
      }
      setDraft(null);
      setFailure(null);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <input
        className={`sg-input sg-anchor${shown ? ' sg-input--invalid' : ''}`}
        type="text"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-label="Anchor name"
        aria-invalid={shown ? true : undefined}
        aria-describedby={shown ? 'sg-anchor-error' : undefined}
        title={locked ?? 'Enter: rename it with all its aliases'}
        readOnly={locked !== undefined}
        value={value}
        onChange={(e) => {
          setDraft(e.target.value);
          setFailure(null);
        }}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
          else if (e.key === 'Escape') {
            setDraft(null);
            setFailure(null);
          }
        }}
      />
      {shown && (
        <p className="sg-field__error" id="sg-anchor-error" role="alert">
          {shown}.
        </p>
      )}
    </>
  );
}
