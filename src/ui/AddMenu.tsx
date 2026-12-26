import { useMemo, useState } from 'react';
import type { Document } from 'yaml';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { addEntity, templatesFor } from '../edit/entities';
import { addObject } from '../edit/geometry';
import type { Patch } from '../edit/patch';
import { addShared, type NewShared } from '../edit/shared';
import { MATERIAL_KEYS, SHAPE_KEYS } from '../model/outline';

interface Added {
  patches: Patch[];
  id: string;
}

interface MenuProps {
  title: string;
  options: readonly { value: string; label: string }[];
  /** Options under a heading of their own. */
  group?: { label: string; options: readonly { value: string; label: string }[] };
  /** Why nothing can be added now. */
  locked?: string | undefined;
  add: (text: string, doc: Document, value: string) => Added;
}

/** A menu that adds what is chosen and selects it; always back on its title. */
function AddMenu({ title, options, group, locked, add }: MenuProps) {
  const store = useAppStoreApi();
  const [error, setError] = useState<string | null>(null);
  const choose = (value: string, label: string) => {
    store.getState().settle(); // just typed in the YAML pane
    const current = store.getState().file?.yaml;
    if (!current) return;
    try {
      const { patches, id } = add(current.text, current.doc, value);
      store.getState().edit(patches, { label: `${title}: ${label}` });
      store.getState().reveal(id);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const show = (o: { value: string; label: string }) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  );
  return (
    <>
      <select
        className="sg-add"
        aria-label={title}
        value=""
        disabled={locked !== undefined}
        title={locked}
        onChange={(e) => choose(e.target.value, e.target.selectedOptions[0]?.label ?? '')}
      >
        <option value="" disabled>
          {title}…
        </option>
        {options.map(show)}
        {group && group.options.length > 0 && (
          <optgroup label={group.label}>{group.options.map(show)}</optgroup>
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

const EMPTY = [{ value: '-', label: 'Empty entity' }];

/**
 * Adds an entity to the entity or template `parent` (outline id), to the file
 * without it: empty, or holding an instance of one of the file's templates.
 */
export function AddEntityMenu({
  parent,
  locked,
}: {
  parent?: string;
  locked?: string | undefined;
}) {
  const yaml = useAppStore((s) => s.file?.yaml);
  const templates = useMemo(
    () => (yaml ? templatesFor(yaml.text, yaml.doc, parent) : []),
    [yaml, parent],
  );
  return (
    <AddMenu
      title={parent === undefined ? 'Add entity' : 'Add child'}
      options={EMPTY}
      group={{
        label: 'Instance of a template',
        options: templates.map((t) => ({ value: `*${t}`, label: t })),
      }}
      locked={locked}
      add={(text, doc, value) =>
        addEntity(text, doc, parent, value === '-' ? undefined : value.slice(1))
      }
    />
  );
}

const SHARED = ['medium', 'spectrum'].map((k) => ({ value: k, label: k }));
const MATERIALS = MATERIAL_KEYS.map((k) => ({ value: `material ${k}`, label: k }));

/** Adds a top-level material, medium or spectrum, for the file to share through its anchor. */
export function AddSharedMenu({ locked }: { locked?: string | undefined }) {
  return (
    <AddMenu
      title="Add shared"
      options={SHARED}
      group={{ label: 'Material', options: MATERIALS }}
      locked={locked}
      add={(text, doc, value) => {
        const [kind, descriptor] = value.split(' ');
        return addShared(text, doc, kind as NewShared, descriptor);
      }}
    />
  );
}

const SHAPES = SHAPE_KEYS.map((s) => ({ value: s, label: s }));

/** Adds an object to the geometry of `owner` (outline id), created if it has none. */
export function AddObjectMenu({ owner, locked }: { owner: string; locked?: string | undefined }) {
  return (
    <AddMenu
      title="Add object"
      options={SHAPES}
      locked={locked}
      add={(text, doc, shape) => addObject(text, doc, owner, shape)}
    />
  );
}
