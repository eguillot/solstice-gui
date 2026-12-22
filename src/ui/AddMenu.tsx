import { useMemo, useState } from 'react';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { addEntity, templatesFor } from '../edit/entities';

interface AddMenuProps {
  /** Outline id of the entity or template that gets the child; the file itself without it. */
  parent?: string;
  /** Why nothing can be added now. */
  locked?: string | undefined;
}

/** Adds an entity: empty, or holding an instance of one of the file's templates (M5). */
export function AddMenu({ parent, locked }: AddMenuProps) {
  const store = useAppStoreApi();
  const yaml = useAppStore((s) => s.file?.yaml);
  const [error, setError] = useState<string | null>(null);
  const templates = useMemo(
    () => (yaml ? templatesFor(yaml.text, yaml.doc, parent) : []),
    [yaml, parent],
  );
  const title = parent === undefined ? 'Add entity' : 'Add child';
  const add = (template?: string) => {
    const current = store.getState().file?.yaml;
    if (!current) return;
    try {
      const { patches, id } = addEntity(current.text, current.doc, parent, template);
      store.getState().edit(patches, { label: template ? `Add *${template}` : title });
      store.getState().reveal(id);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      {/* A menu: always back on its title. */}
      <select
        className="sg-add"
        aria-label={title}
        value=""
        disabled={locked !== undefined}
        title={locked}
        onChange={(e) => add(e.target.value.slice(1) || undefined)}
      >
        <option value="" disabled>
          {title}…
        </option>
        <option value="-">Empty entity</option>
        {templates.length > 0 && (
          <optgroup label="Instance of a template">
            {templates.map((t) => (
              <option key={t} value={`*${t}`}>
                {t}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {error && (
        <span className="sg-field__error" role="alert">
          {error}.
        </span>
      )}
    </>
  );
}
