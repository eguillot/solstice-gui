import { useState } from 'react';
import type { Alias, Document, YAMLMap, YAMLSeq } from 'yaml';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { readField, setField, type FieldState } from '../edit/params';
import { arity, checkField } from '../schema/fields';
import type { FormSection } from '../schema/forms';
import type { ParamSpec } from '../schema/params';
import { historyKey } from './keys';
import { useSpecLink } from './spec';

const AXES = ['x', 'y', 'z'];

/** Placeholder of component `c`: the default the parser applies when the key is absent. */
function placeholder(spec: ParamSpec, c: number): string {
  const d = spec.default;
  if (Array.isArray(d)) return String(d[c] ?? '');
  if (d !== undefined) return String(d);
  return spec.defaultText ?? '';
}

/** The M3 alias policy, chosen in the properties panel. */
export interface AliasPolicy {
  /** The Document while editing shared text for every usage; aliases are read-only otherwise. */
  shared?: Document;
  /** Switch to editing the shared text for every usage. */
  onEditAll: () => void;
  /** Replace this alias by a local copy of its anchored node. */
  onCopy: (alias: Alias, parent: YAMLMap | YAMLSeq) => void;
}

interface FieldProps {
  /** Outline id of the selected node: merges a field's keystrokes into one undo step. */
  owner: string;
  section: FormSection;
  name: string;
  spec: ParamSpec;
  /** Why the field cannot be edited here, if it cannot. */
  locked?: string;
  policy: AliasPolicy;
}

/**
 * One parameter: an input per component, validated as typed. Each valid
 * keystroke patches the YAML (merged into one undo step per field); an
 * invalid one only shows why, and the YAML keeps the last valid value.
 */
function Field({ owner, section, name, spec, locked, policy }: FieldProps) {
  const specLink = useSpecLink();
  const store = useAppStoreApi();
  const path = [...section.prefix, name];
  const state: FieldState = readField(section.base, path, spec, policy.shared);
  const n = arity(spec);
  const source = state.kind === 'value' ? state.texts : [];
  const [drafts, setDrafts] = useState<string[] | null>(null);
  const shown = Array.from({ length: n }, (_, c) => drafts?.[c] ?? source[c] ?? '');
  // Absent key: blank components take the parser's default, if constant.
  const fill = (texts: string[]) =>
    texts.map((t, c) =>
      t.trim() === '' && state.kind !== 'value' && spec.default !== undefined
        ? placeholder(spec, c)
        : t,
    );
  // Absent and left blank: nothing to write, nothing to report.
  const blank = (texts: string[]) => state.kind !== 'value' && texts.every((t) => t.trim() === '');
  const errors = drafts && !blank(drafts) ? checkField(spec, fill(drafts)) : [];
  const alias = state.kind === 'alias' ? `shared through *${state.alias}` : undefined;
  const structured =
    state.kind === 'structured' ? `${state.what}: edit it in the YAML tab` : undefined;
  const reason = locked ?? alias ?? structured;
  const id = `sg-field-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');

  const change = (c: number, value: string) => {
    const next = shown.slice();
    next[c] = value;
    setDrafts(next);
    if (blank(next)) return;
    const texts = fill(next);
    if (checkField(spec, texts).some((e) => e !== undefined)) return;
    const { file } = store.getState();
    if (!file) return;
    const patches = setField(file.yaml.text, section.base, path, spec, texts, policy.shared);
    if (patches.length > 0) {
      store.getState().edit(patches, {
        label: policy.shared ? `Set ${name} (all usages)` : `Set ${name}`,
        mergeKey: `form:${owner}:${path.join('.')}`,
      });
    }
  };

  const error = errors.find((e) => e !== undefined);
  return (
    <div
      className="sg-field"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrafts(null);
      }}
    >
      <label className="sg-field__label" htmlFor={`${id}-0`}>
        {name}
        {spec.required && <span aria-hidden> *</span>}
      </label>
      <div className="sg-field__inputs" data-arity={n}>
        {spec.type === 'enum' ? (
          <select
            id={`${id}-0`}
            className={`sg-input${errors[0] ? ' sg-input--invalid' : ''}`}
            aria-label={name}
            value={shown[0] ?? ''}
            disabled={reason !== undefined}
            title={reason}
            onChange={(e) => change(0, e.target.value)}
          >
            {state.kind !== 'value' && (
              <option value="">{`default: ${placeholder(spec, 0)}`}</option>
            )}
            {/* A word the spec does not know stays shown, so that it can be replaced. */}
            {state.kind === 'value' && !spec.values?.includes(shown[0] ?? '') && (
              <option value={shown[0]}>{shown[0]}</option>
            )}
            {spec.values?.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          shown.map((t, c) => (
            <input
              key={c}
              id={`${id}-${c}`}
              className={`sg-input${errors[c] ? ' sg-input--invalid' : ''}`}
              type="text"
              inputMode={spec.type === 'string' ? 'text' : 'decimal'}
              spellCheck={false}
              autoComplete="off"
              aria-label={n > 1 ? `${name} ${AXES[c]}` : name}
              aria-invalid={errors[c] ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              placeholder={state.kind === 'value' ? undefined : placeholder(spec, c)}
              value={t}
              readOnly={reason !== undefined}
              title={reason}
              onChange={(e) => change(c, e.target.value)}
              onKeyDown={(e) => {
                // The store's history, not the input's own: Undo means the same
                // everywhere (ADR 0007), and drafts give way to the restored text.
                const action = historyKey(e);
                if (!action) return;
                e.preventDefault();
                e.stopPropagation();
                setDrafts(null);
                if (action === 'undo') store.getState().undo();
                else store.getState().redo();
              }}
            />
          ))
        )}
      </div>
      {structured && !locked && (
        <p className="sg-field__note">
          {structured[0]?.toUpperCase()}
          {structured.slice(1)}.
        </p>
      )}
      {state.kind === 'invalid' && !drafts && (
        <p className="sg-field__note">Not a valid value: typing rewrites it.</p>
      )}
      {state.kind === 'alias' && !locked && (
        <p className="sg-field__note sg-shared">
          Shared through <code>*{state.alias}</code>.{' '}
          <button type="button" onClick={policy.onEditAll}>
            Edit all usages
          </button>{' '}
          <button type="button" onClick={() => policy.onCopy(state.node, state.parent)}>
            Copy here
          </button>
        </p>
      )}
      {error && (
        <p className="sg-field__error" id={`${id}-error`} role="alert">
          {error}{' '}
          <a href={specLink(spec.spec)} target="_blank" rel="noreferrer">
            spec
          </a>
        </p>
      )}
    </div>
  );
}

/** Generated form of the selected node (entity transform, object shape and transform). */
export function ParamForm({
  owner,
  sections,
  locked,
  policy,
}: {
  owner: string;
  sections: FormSection[];
  locked?: string;
  policy: AliasPolicy;
}) {
  const specLink = useSpecLink();
  // Re-render on every text change: fields read their state from the current Document.
  useAppStore((s) => s.file);
  return (
    <form className="sg-form" onSubmit={(e) => e.preventDefault()} aria-label="Parameters">
      {sections.map((section) => (
        <fieldset key={section.prefix.join('.')} className="sg-form__section">
          <legend>
            {section.title}{' '}
            <a href={specLink(section.spec)} target="_blank" rel="noreferrer">
              spec
            </a>
          </legend>
          {Object.entries(section.schema).map(([name, spec]) => (
            <Field
              key={name}
              owner={owner}
              section={section}
              name={name}
              spec={spec}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          ))}
        </fieldset>
      ))}
    </form>
  );
}
