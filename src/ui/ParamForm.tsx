import { useEffect, useMemo, useRef, useState } from 'react';
import {
  isAlias,
  isMap,
  isScalar,
  type Alias,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { addPolyclip, movePolyclip, readClipList, removePolyclip } from '../edit/clips';
import { readField, setField, type FieldState } from '../edit/params';
import type { Patch } from '../edit/patch';
import { setValue, sharedFor } from '../edit/shared';
import { readSpectrum } from '../edit/spectrum';
import {
  readMap,
  readSides,
  removeKey,
  switchKind,
  toDoubleSided,
  toSingleSided,
} from '../edit/structure';
import { filePaths } from '../io/assets';
import { CIRCLE, MAX_POLYCLIPS, OPERATION } from '../schema/clip';
import { arity, checkField, identifierError } from '../schema/fields';
import type { FormSection, KindChoice } from '../schema/forms';
import { stepsOf, stepText } from '../schema/steps';
import { paramError, type ParamSpec } from '../schema/params';
import { historyKey } from './keys';
import { SpectrumEditor } from './SpectrumEditor';
import { deref, getValue, scalarText } from '../yaml/nodes';
import { useSpecLink } from './spec';
import { VerticesTable } from './VerticesTable';

const AXES = ['x', 'y', 'z'];

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = {
  ArrowUp: 1,
  PageUp: 1,
  ArrowDown: -1,
  PageDown: -1,
};
const stepSize = (e: { shiftKey: boolean; altKey: boolean }) =>
  e.shiftKey ? 'coarse' : e.altKey ? 'fine' : 'normal';
/** Scroll that makes one step, in px: less than a mouse notch (about 100). */
const WHEEL_NOTCH = 50;

/** Where stepping an empty component starts: its default, when it is a number. */
function numericDefault(spec: ParamSpec, c: number): number {
  const d: unknown = Array.isArray(spec.default) ? spec.default[c] : spec.default;
  return typeof d === 'number' ? d : 0;
}

/** Placeholder of component `c`: the default the parser applies when the key is absent. */
function placeholder(spec: ParamSpec, c: number): string {
  const d = spec.default;
  if (Array.isArray(d)) return String(d[c] ?? '');
  if (d !== undefined) return String(d);
  return spec.defaultText ?? '';
}

/**
 * A field's name, with its help one press away (a tooltip is out of reach
 * for touch and keyboard). The help itself is `HelpText`, under the field.
 */
function FieldLabel({
  id,
  name,
  spec,
  htmlFor,
  open,
  onToggle,
}: {
  id: string;
  name: string;
  spec: ParamSpec;
  /** The input, or undefined when the field is a table. */
  htmlFor?: string;
  open: boolean;
  onToggle: () => void;
}) {
  const text = (
    <>
      {name}
      {spec.required && <span aria-hidden> *</span>}
    </>
  );
  return (
    <span className="sg-field__label" title={spec.help}>
      {htmlFor ? <label htmlFor={htmlFor}>{text}</label> : text}
      {spec.help && (
        <button
          type="button"
          className="sg-help"
          aria-label={`Help on ${name}`}
          aria-expanded={open}
          aria-controls={`${id}-help`}
          onClick={onToggle}
        >
          ?
        </button>
      )}
    </span>
  );
}

/** Hidden, it still describes the input to a screen reader. */
function HelpText({ id, spec, open }: { id: string; spec: ParamSpec; open: boolean }) {
  if (!spec.help) return null;
  return (
    <p className="sg-field__note" id={`${id}-help`} hidden={!open}>
      {spec.help}
    </p>
  );
}

/** The opened files a path may name, relative to the run folder; none, no menu. */
function FileSelect({
  extension,
  name,
  value,
  onPick,
}: {
  extension: string;
  name: string;
  value: string;
  onPick: (path: string) => void;
}) {
  const assets = useAppStore((s) => s.file?.assets);
  const runDir = useAppStore((s) => s.file?.runDir ?? '');
  const paths = useMemo(
    () => (assets ? filePaths(assets, runDir, extension) : []),
    [assets, runDir, extension],
  );
  if (paths.length === 0) return null;
  return (
    <select
      className="sg-input sg-file"
      aria-label={`Choose the file of ${name}`}
      value={paths.includes(value) ? value : ''}
      onChange={(e) => onPick(e.target.value)}
    >
      <option value="" disabled>
        Choose an opened .{extension} file…
      </option>
      {paths.map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
    </select>
  );
}

/** A sibling's name (spec: #entity, #anchors), in the words of the diagnostics. */
function takenError(section: FormSection, name: string, text: string): string | undefined {
  if (!section.taken?.[name]?.includes(text)) return undefined;
  return section.spec === 'anchors'
    ? `an anchor named \`${text}\` is already defined in this entity`
    : 'another entity has this name';
}

/**
 * What is wrong in the file with the field `name` of `section`, in the words
 * of its diagnostic: missing, invalid, or a name refused or already taken.
 * Read through aliases, whatever the policy.
 */
function fileError(
  doc: Document | undefined,
  section: FormSection,
  name: string,
  spec: ParamSpec,
): string | undefined {
  if (!doc) return undefined;
  let map: YAMLMap = section.base;
  for (const key of section.prefix) {
    const raw: unknown = getValue(map, key);
    // The missing key is the mapping's (a hyperbol's `focals`), not those under
    // it; an optional mapping that is not set misses nothing.
    if (raw === undefined)
      return spec.required && !section.optional
        ? `missing required parameter \`${key}\``
        : undefined;
    const node: unknown = deref(doc, raw).node;
    // Not a mapping: the diagnostic is about this value, not about the fields under it.
    if (!isMap(node)) return undefined;
    map = node;
  }
  const error = paramError(doc, map, name, spec);
  if (error || !spec.identifier) return error;
  const text = scalarText(deref(doc, getValue(map, name)).node);
  if (text === undefined) return undefined;
  if (spec.identifier.reserved?.includes(text)) return `the name \`${text}\` is reserved`;
  return identifierError(text) ?? takenError(section, name, text);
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
  /** Open a spectrum table in place of the real (`<mtl-data>`). */
  onSpectrum?: () => void;
}

/**
 * A parameter that is, or may be, a spectrum list: the table when it is one
 * (or when asked for), the ordinary input otherwise, with a button to
 * write a spectrum in place of the real.
 */
function ParamField(props: FieldProps) {
  const { owner, section, name, spec, locked, policy } = props;
  const [asTable, setAsTable] = useState(false);
  const [help, setHelp] = useState(false);
  const specLink = useSpecLink();
  const doc = useAppStore((st) => st.file?.yaml.doc);
  if (spec.type !== 'spectrum' && !spec.spectrum) return <Field {...props} />;
  const path = [...section.prefix, name];
  const state = readSpectrum(section.base, path, policy.shared);
  // Through `*alias`, what the anchor holds decides between the table and the input.
  const target = state.kind === 'alias' && doc ? readSpectrum(section.base, path, doc) : state;
  const list = target.kind === 'list' || target.kind === 'complex';
  const id = `sg-field-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');
  const empty = target.kind === 'list' && target.rows.length === 0;
  const missing = list
    ? empty
      ? 'an empty spectrum: paste or import its points'
      : undefined
    : fileError(doc, section, name, spec);
  if (spec.type !== 'spectrum' && !list && !asTable) {
    return (
      <Field
        {...props}
        {...(locked === undefined && state.kind !== 'alias'
          ? { onSpectrum: () => setAsTable(true) }
          : {})}
      />
    );
  }
  return (
    <div className={`sg-field sg-field--spectrum${missing ? ' sg-field--invalid' : ''}`}>
      <span className="sg-field__label">
        <FieldLabel id={id} name={name} spec={spec} open={help} onToggle={() => setHelp(!help)} />{' '}
        <a href={specLink('spectrum')} target="_blank" rel="noreferrer">
          spec
        </a>
      </span>
      <HelpText id={id} spec={spec} open={help} />
      {/* Not in a top-level spectrum itself, which is defined here. */}
      {section.spec !== 'spectrum' && (
        <ReferenceSelect
          owner={owner}
          section={section}
          path={path}
          kind="spectrum"
          label="spectrum"
          policy={policy}
          {...(locked !== undefined ? { locked } : {})}
        />
      )}
      <SpectrumEditor
        owner={owner}
        section={section}
        name={name}
        spec={spec}
        state={state}
        policy={policy}
        {...(locked !== undefined ? { locked } : {})}
      />
      {missing && <p className="sg-field__error">{missing}</p>}
      {asTable && !list && (
        <button
          type="button"
          className="sg-field__reset"
          aria-label={`Edit ${name} as a single value`}
          onClick={() => setAsTable(false)}
        >
          value
        </button>
      )}
    </div>
  );
}

/**
 * One parameter: an input per component, validated as typed. Each valid
 * keystroke patches the YAML (merged into one undo step per field); an
 * invalid one only shows why, and the YAML keeps the last valid value.
 */
function Field({ owner, section, name, spec, locked, policy, onSpectrum }: FieldProps) {
  const specLink = useSpecLink();
  const store = useAppStoreApi();
  const doc = useAppStore((st) => st.file?.yaml.doc);
  const path = [...section.prefix, name];
  const state: FieldState = readField(section.base, path, spec, policy.shared);
  const n = arity(spec);
  const source = state.kind === 'value' ? state.texts : [];
  const [drafts, setDrafts] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  /** Component the touch buttons step: the last one focused. */
  const [active, setActive] = useState(0);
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
  // A sibling's name is taken (spec: #entity, #anchors): reported, not written.
  const check = (texts: string[]) =>
    checkField(spec, texts).map((e, c) => e ?? takenError(section, name, (texts[c] ?? '').trim()));
  const errors = drafts && !blank(drafts) ? check(fill(drafts)) : [];
  // Pivot targets naming the field's value when the node was selected: a rename leaves them.
  const [origin, setOrigin] = useState({ owner, text: source[0] ?? '' });
  if (origin.owner !== owner) setOrigin({ owner, text: source[0] ?? '' });
  const references = name === 'name' && section.references ? section.references(origin.text) : [];
  const renamed = (source[0] ?? '') !== origin.text;
  const alias = state.kind === 'alias' ? `shared through *${state.alias}` : undefined;
  const structured =
    state.kind === 'structured' ? `${state.what}: edit it in the YAML tab` : undefined;
  const reason = locked ?? alias ?? structured;
  const id = `sg-field-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');

  const change = (c: number, value: string) => {
    const next = shown.slice();
    next[c] = value;
    setDrafts(next);
    write(next);
  };

  /**
   * Patch the YAML with `next` if it is valid; false when nothing could be
   * written. `written` runs once it is, after a pause in a large scene.
   */
  const write = (next: string[], written?: () => void): boolean => {
    if (blank(next)) return false;
    const texts = fill(next);
    if (check(texts).some((e) => e !== undefined)) return false;
    const mergeKey = `form:${owner}:${path.join('.')}`;
    store.getState().writeTyped(mergeKey, () => {
      const { file } = store.getState();
      if (!file) return;
      const patches = setField(file.yaml.text, section.base, path, spec, texts, policy.shared);
      if (patches.length > 0) {
        store.getState().edit(patches, {
          label: policy.shared ? `Set ${name} (all usages)` : `Set ${name}`,
          mergeKey,
        });
      }
      written?.();
    });
    return true;
  };

  const steps = reason === undefined ? stepsOf(spec) : undefined;
  /** Step component `c` up or down; an empty one starts from its default, else from 0. */
  const step = (c: number, sign: 1 | -1, size: 'normal' | 'coarse' | 'fine') => {
    if (!steps) return;
    const text = shown[c]?.trim() ? (shown[c] ?? '') : String(numericDefault(spec, c));
    const value = stepText(spec, text, sign * steps[size]);
    if (value === undefined) return;
    const next = shown.slice();
    next[c] = value;
    // A draft until it is written (another component may be missing), then the field
    // shows the file again.
    setDrafts(next);
    write(next, () => setDrafts(null));
  };

  // The wheel steps the focused input only: scrolling the panel changes nothing.
  // A native listener, since React's are passive and could not stop the scroll.
  const inputs = useRef<HTMLDivElement>(null);
  const wheel = useRef(0);
  useEffect(() => {
    const el = inputs.current;
    if (!el || !steps) return;
    const onWheel = (e: WheelEvent) => {
      const focused = el.ownerDocument.activeElement;
      if (e.ctrlKey || e.metaKey || !focused || e.target !== focused) return;
      const c = [...el.querySelectorAll('input')].findIndex((i) => i === focused);
      // Browsers turn Shift+wheel into a horizontal scroll.
      const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 0 ? 1 : 33);
      if (c < 0 || delta === 0) return;
      e.preventDefault();
      // At most one step an event; a trackpad's small ones add up.
      if (wheel.current * delta < 0) wheel.current = 0;
      wheel.current += delta;
      if (Math.abs(wheel.current) < WHEEL_NOTCH) return;
      wheel.current = 0;
      step(c, delta < 0 ? 1 : -1, stepSize(e));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // An optional key that is set can go: Solstice then applies its default.
  const removable =
    !spec.required && (state.kind === 'value' || state.kind === 'invalid') && reason === undefined;
  const remove = () => {
    const { file } = store.getState();
    if (!file) return;
    setDrafts(null);
    try {
      const patches = removeKey(file.yaml.text, section.base, path, policy.shared);
      if (patches.length > 0) store.getState().edit(patches, { label: `Remove ${name}` });
      setFailure(null);
    } catch (e) {
      setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
    }
  };

  const typed = errors.find((e) => e !== undefined) ?? failure ?? undefined;
  // Nothing wrong being typed: what the file itself has wrong (AUD-02).
  const inFile = typed ? undefined : fileError(doc, section, name, spec);
  const error = typed ?? inFile;
  const invalid = (c: number) => errors[c] !== undefined || inFile !== undefined;
  const unit = spec.unit === 'length' ? undefined : spec.unit;
  const described =
    [unit && `${id}-unit`, spec.help && `${id}-help`, error && `${id}-error`]
      .filter(Boolean)
      .join(' ') || undefined;
  const hint =
    steps && `↑ ↓ or wheel: ${steps.normal}; with Shift: ${steps.coarse}; with Alt: ${steps.fine}`;
  const component = Math.min(active, n - 1);
  const target = n > 1 ? `${name} ${AXES[component]}` : name;
  return (
    <div
      className={`sg-field${steps ? ' sg-field--steps' : ''}${error ? ' sg-field--invalid' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrafts(null);
      }}
    >
      <FieldLabel
        id={id}
        name={name}
        spec={spec}
        htmlFor={`${id}-0`}
        open={help}
        onToggle={() => setHelp(!help)}
      />
      <div className="sg-field__inputs" data-arity={n} ref={inputs}>
        {spec.type === 'enum' ? (
          <select
            id={`${id}-0`}
            className={`sg-input${invalid(0) ? ' sg-input--invalid' : ''}`}
            aria-label={name}
            aria-invalid={invalid(0) ? true : undefined}
            aria-describedby={described}
            value={shown[0] ?? ''}
            disabled={reason !== undefined}
            title={reason}
            onChange={(e) => change(0, e.target.value)}
          >
            {state.kind !== 'value' && (
              <option value="">
                {spec.required ? '(none)' : `default: ${placeholder(spec, 0)}`}
              </option>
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
              className={`sg-input${invalid(c) ? ' sg-input--invalid' : ''}`}
              type="text"
              inputMode={spec.type === 'string' ? 'text' : 'decimal'}
              spellCheck={false}
              autoComplete="off"
              aria-label={n > 1 ? `${name} ${AXES[c]}` : name}
              aria-invalid={invalid(c) ? true : undefined}
              aria-describedby={described}
              placeholder={state.kind === 'value' ? undefined : placeholder(spec, c)}
              value={t}
              readOnly={reason !== undefined}
              title={reason ?? hint}
              onFocus={() => setActive(c)}
              onChange={(e) => change(c, e.target.value)}
              onKeyDown={(e) => {
                const direction = STEP_KEYS[e.key];
                if (steps && direction && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  step(c, direction, e.key.startsWith('Page') ? 'coarse' : stepSize(e));
                  return;
                }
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
        {unit && (
          <span className="sg-field__unit" id={`${id}-unit`}>
            {unit}
          </span>
        )}
        {steps && (
          // Shown on touch screens only (app.css). Pressing one keeps the focus where it is.
          <span className="sg-steppers" onMouseDown={(e) => e.preventDefault()}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Decrease ${target}`}
              onClick={() => step(component, -1, 'normal')}
            >
              −
            </button>
            {n > 1 && <span aria-hidden>{AXES[component]}</span>}
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Increase ${target}`}
              onClick={() => step(component, 1, 'normal')}
            >
              +
            </button>
          </span>
        )}
      </div>
      {spec.file && reason === undefined && (
        <FileSelect
          extension={spec.file}
          name={name}
          value={source[0] ?? ''}
          onPick={(path) => {
            write([path]);
            setDrafts(null);
          }}
        />
      )}
      {removable && (
        <button
          type="button"
          className="sg-field__reset"
          aria-label={`Remove ${name} (use the default)`}
          title="Remove the key: Solstice applies its default"
          onClick={remove}
        >
          default
        </button>
      )}
      {onSpectrum && (
        <button
          type="button"
          className="sg-field__reset"
          aria-label={`Edit ${name} per wavelength`}
          title="Give a value for each wavelength (a {wavelength, data} list) in place of a single value"
          onClick={onSpectrum}
        >
          per wavelength
        </button>
      )}
      <HelpText id={id} spec={spec} open={help} />
      {structured && !locked && (
        <p className="sg-field__note">
          {structured[0]?.toUpperCase()}
          {structured.slice(1)}.
        </p>
      )}
      {references.length > 0 && !reason && (
        <p className="sg-field__note">
          {renamed ? 'Still naming ' : 'Named by pivot targets '}
          {renamed && <code>{origin.text}</code>}
          {renamed && ': '}
          {references.map((r, i) => (
            <span key={r}>
              {i > 0 && ', '}
              <code>{r}</code>
            </span>
          ))}
          {renamed
            ? '. Renaming does not update them: edit them in the YAML tab.'
            : '. Renaming does not update them.'}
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
        // Announced as typed; what the file already had wrong is only described.
        <p className="sg-field__error" id={`${id}-error`} role={typed ? 'alert' : undefined}>
          {error}{' '}
          <a href={specLink(spec.spec)} target="_blank" rel="noreferrer">
            spec
          </a>
        </p>
      )}
    </div>
  );
}

/**
 * The kind of a section's node (sun shape, material descriptor). A switch
 * keeps the parameters both kinds share and drops the others; the new
 * kind's required parameters are then reported until filled in.
 */
function KindSelect({
  owner,
  section,
  choice,
  locked,
  policy,
}: {
  owner: string;
  section: FormSection;
  choice: KindChoice;
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const [failure, setFailure] = useState<string | null>(null);
  const state = readMap(section.base, choice.path, policy.shared);
  const reason =
    locked ??
    (state.kind === 'alias'
      ? `shared through *${state.alias}`
      : state.kind === 'map' || state.kind === 'absent'
        ? undefined
        : 'not a mapping: edit it in the YAML tab');
  const id = `sg-kind-${owner}-${[...choice.path, choice.label].join('-')}`.replace(/[^\w-]/g, '_');

  const change = (value: string) => {
    const { file } = store.getState();
    if (!file) return;
    const from = choice.current;
    const to = value === '' ? undefined : value;
    try {
      const patches = switchKind(
        file.yaml.text,
        section.base,
        {
          path: choice.path,
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          carry: from !== undefined && to !== undefined ? choice.carry(from, to) : [],
          empty: to !== undefined ? choice.empty(to) : '',
        },
        policy.shared,
      );
      if (patches.length > 0) {
        store.getState().edit(patches, {
          label: to ? `Switch ${choice.label} to ${to}` : `Remove ${choice.label}`,
        });
      }
      setFailure(null);
    } catch (e) {
      setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
    }
  };

  return (
    <div className={`sg-field${choice.missing ? ' sg-field--invalid' : ''}`}>
      <label className="sg-field__label" htmlFor={id}>
        {choice.label}
      </label>
      <div className="sg-field__inputs">
        <select
          id={id}
          className={`sg-input${choice.missing ? ' sg-input--invalid' : ''}`}
          aria-invalid={choice.missing ? true : undefined}
          aria-describedby={choice.missing ? `${id}-error` : undefined}
          value={choice.current ?? ''}
          disabled={reason !== undefined}
          title={reason}
          onChange={(e) => change(e.target.value)}
        >
          {choice.none !== undefined && <option value="">{choice.none}</option>}
          {choice.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
      {choice.missing && (
        <p className="sg-field__error" id={`${id}-error`}>
          {choice.missing}
        </p>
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
      {failure && (
        <p className="sg-field__error" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
}

/**
 * The value at `path` as a whole: an alias to one of the file's top-level
 * items `kind`, or a new one written here (`create`), whose required
 * parameters are then reported until filled in.
 */
function ReferenceSelect({
  owner,
  section,
  path,
  kind,
  create = [],
  label,
  locked,
  policy,
}: {
  owner: string;
  section: FormSection;
  path: readonly string[];
  kind: 'material' | 'medium' | 'spectrum';
  create?: readonly { label: string; value: string }[];
  label: string;
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const yaml = useAppStore((s) => s.file?.yaml);
  const [failure, setFailure] = useState<string | null>(null);
  const key = path[path.length - 1] ?? '';
  // Read through the aliases above; written there only as the policy allows.
  const above = path.slice(0, -1);
  const seen = readMap(section.base, above, yaml?.doc);
  const holder = readMap(section.base, above, policy.shared);
  const map = seen.kind === 'map' ? seen.map : undefined;
  const raw = map && getValue(map, key);
  const current = isAlias(raw) ? `*${raw.source}` : raw === undefined ? '' : 'own';
  const defined = useMemo(
    () => (yaml && map ? sharedFor(yaml.text, yaml.doc, map, key, kind).map((m) => `*${m}`) : []),
    [yaml, map, key, kind],
  );
  if (!map) return null;
  const reason =
    locked ?? (holder.kind === 'alias' ? `shared through *${holder.alias}` : undefined);
  const shared = isAlias(raw) && !defined.includes(current) ? [current, ...defined] : defined;
  // A spectrum is offered next to the table, which says what is missing.
  if (create.length === 0 && shared.length === 0) return null;
  const id = `sg-ref-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');
  const missing = raw === undefined && create.length > 0;

  const change = (value: string, text: string) => {
    const file = store.getState().file;
    if (!file) return;
    try {
      const patches = setValue(file.yaml.text, file.yaml.doc, map, key, value);
      if (patches.length > 0) store.getState().edit(patches, { label: `Set ${key} to ${text}` });
      setFailure(null);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className={`sg-field${missing ? ' sg-field--invalid' : ''}`}>
      <label className="sg-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="sg-field__inputs">
        <select
          id={id}
          className={`sg-input${missing ? ' sg-input--invalid' : ''}`}
          aria-invalid={missing ? true : undefined}
          aria-describedby={missing ? `${id}-error` : undefined}
          value={current}
          disabled={reason !== undefined}
          title={reason}
          onChange={(e) =>
            change(e.target.value, e.target.selectedOptions[0]?.label ?? e.target.value)
          }
        >
          {raw === undefined && <option value="">(none)</option>}
          {current === 'own' && <option value="own">defined here</option>}
          {shared.length > 0 && (
            <optgroup label="Defined in the file">
              {shared.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </optgroup>
          )}
          {create.length > 0 && (
            <optgroup label="New, only here">
              {create.map((c) => (
                <option key={c.label} value={c.value}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {missing && (
        <p className="sg-field__error" id={`${id}-error`}>
          missing required `{key}`
        </p>
      )}
      {failure && (
        <p className="sg-field__error" role="alert">
          {failure}.
        </p>
      )}
    </div>
  );
}

/**
 * Single- or double-sided material (spec: solstice-format.md#material). To
 * double-sided: the descriptor is written as both sides, so nothing changes
 * in meaning. To single-sided: one side's descriptor is kept, the other
 * goes (only offered as a plain switch when both sides read alike).
 */
function SidesSelect({
  owner,
  section,
  path,
  locked,
  policy,
}: {
  owner: string;
  section: FormSection;
  path: string[];
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const [failure, setFailure] = useState<string | null>(null);
  const sides = readSides(section.base, path, policy.shared);
  const shared = readMap(section.base, path, policy.shared);
  if (sides.kind === 'other') return null;
  const reason =
    locked ?? (shared.kind === 'alias' ? `shared through *${shared.alias}` : undefined);
  const id = `sg-sides-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');
  const keepOptions =
    sides.kind === 'double'
      ? sides.same
        ? [{ value: 'front', label: 'single-sided' }]
        : sides.present.map((side) => ({
            value: side,
            label: `single-sided: keep ${side}`,
          }))
      : [];

  const change = (value: string) => {
    const { file } = store.getState();
    if (!file) return;
    try {
      const patches =
        value === 'double'
          ? toDoubleSided(file.yaml.text, section.base, path, policy.shared)
          : toSingleSided(
              file.yaml.text,
              section.base,
              path,
              value === 'back' ? 'back' : 'front',
              policy.shared,
            );
      if (patches.length > 0) {
        store.getState().edit(patches, {
          label:
            value === 'double'
              ? 'Make the material double-sided'
              : 'Make the material single-sided',
        });
      }
      setFailure(null);
    } catch (e) {
      setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
    }
  };

  return (
    <div className="sg-field">
      <label className="sg-field__label" htmlFor={id}>
        sides
      </label>
      <div className="sg-field__inputs">
        <select
          id={id}
          className="sg-input"
          value={sides.kind === 'double' ? 'double' : 'single'}
          disabled={reason !== undefined}
          title={reason}
          onChange={(e) => change(e.target.value)}
        >
          {sides.kind === 'single' && <option value="single">single-sided</option>}
          <option value="double">double-sided</option>
          {keepOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {failure && (
        <p className="sg-field__error" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
}

/** `Shared through *x` with the two ways out of the M3 alias policy. */
function SharedNote({
  alias,
  node,
  parent,
  policy,
}: {
  alias: string;
  node: Alias;
  parent: YAMLMap | YAMLSeq;
  policy: AliasPolicy;
}) {
  return (
    <p className="sg-field__note sg-shared">
      Shared through <code>*{alias}</code>.{' '}
      <button type="button" onClick={policy.onEditAll}>
        Edit all usages
      </button>{' '}
      <button type="button" onClick={() => policy.onCopy(node, parent)}>
        Copy here
      </button>
    </p>
  );
}

/** A polyclip's contour: `circle` or `vertices`, one of them (spec: #clip). */
const CONTOUR: KindChoice = {
  label: 'contour',
  path: [],
  options: ['circle', 'vertices'],
  carry: () => [],
  // Nothing invented: a circle without its radius, a polygon without vertices.
  empty: (k) => (k === 'circle' ? '{}' : '[]'),
};

/**
 * A shape's polyclip list (spec: solstice-format.md#clip): one group per
 * polyclip, in order (each clips what the previous ones left), with its
 * operation, its contour kind and the contour's parameters or vertices.
 */
function ClipList({
  owner,
  section,
  clip,
  locked,
  policy,
}: {
  owner: string;
  section: FormSection;
  clip: { path: string[]; required: boolean };
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const [failure, setFailure] = useState<string | null>(null);
  const state = readClipList(section.base, clip.path, policy.shared);

  const run = (label: string, make: (text: string) => Patch[]) => {
    const { file } = store.getState();
    if (!file) return;
    try {
      const patches = make(file.yaml.text);
      if (patches.length > 0) store.getState().edit(patches, { label });
      setFailure(null);
    } catch (e) {
      setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
    }
  };

  const count = state.kind === 'list' ? state.node.items.length : 0;
  const editable = locked === undefined && (state.kind === 'list' || state.kind === 'absent');
  return (
    <div className="sg-clips" role="group" aria-label="clip">
      <span className="sg-field__label">clip{clip.required && <span aria-hidden> *</span>}</span>
      {state.kind === 'alias' && !locked && (
        <SharedNote alias={state.alias} node={state.node} parent={state.parent} policy={policy} />
      )}
      {state.kind === 'invalid' && (
        <p className="sg-field__note">Not a polyclip list: edit it in the YAML tab.</p>
      )}
      {state.kind === 'absent' && (
        <p className={clip.required ? 'sg-field__error' : 'sg-field__note'}>
          {clip.required
            ? 'missing required parameter `clip`: add a polyclip'
            : 'No clip: the whole surface is kept.'}
        </p>
      )}
      {state.kind === 'list' &&
        state.items.map((item, i) => {
          const sub = `${owner}/clip/${i}`;
          return (
            <fieldset key={i} className="sg-clip">
              <legend>
                polyclip {i + 1}
                {editable && (
                  <span className="sg-clip__actions">
                    <button
                      type="button"
                      aria-label={`Move polyclip ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() =>
                        run(`Move polyclip ${i + 1} up`, (t) =>
                          movePolyclip(t, section.base, clip.path, i, -1, policy.shared),
                        )
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move polyclip ${i + 1} down`}
                      disabled={i === count - 1}
                      onClick={() =>
                        run(`Move polyclip ${i + 1} down`, (t) =>
                          movePolyclip(t, section.base, clip.path, i, 1, policy.shared),
                        )
                      }
                    >
                      ↓
                    </button>
                    {/* The only polyclip stays: remove the whole clip where it is optional. */}
                    {count > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove polyclip ${i + 1}`}
                        onClick={() =>
                          run(`Remove polyclip ${i + 1}`, (t) =>
                            removePolyclip(t, section.base, clip.path, i, policy.shared),
                          )
                        }
                      >
                        ✕
                      </button>
                    )}
                  </span>
                )}
              </legend>
              {item.kind === 'alias' && !locked && (
                <SharedNote
                  alias={item.alias}
                  node={item.node}
                  parent={item.parent}
                  policy={policy}
                />
              )}
              {item.kind === 'invalid' && (
                <p className="sg-field__note">Not a mapping: edit it in the YAML tab.</p>
              )}
              {item.kind === 'map' && (
                <Polyclip owner={sub} map={item.map} locked={locked} policy={policy} />
              )}
            </fieldset>
          );
        })}
      {editable && count < MAX_POLYCLIPS && (
        <p className="sg-clips__add">
          {(['AND', 'SUB'] as const).map((op) => (
            <button
              key={op}
              type="button"
              onClick={() =>
                run(`Add a ${op} polyclip`, (t) =>
                  addPolyclip(t, section.base, clip.path, op, policy.shared),
                )
              }
            >
              Add {op}
            </button>
          ))}
          {!clip.required && state.kind === 'list' && (
            <button
              type="button"
              title="Remove the key: the whole surface is kept"
              onClick={() =>
                run('Remove clip', (t) => removeKey(t, section.base, clip.path, policy.shared))
              }
            >
              Remove clip
            </button>
          )}
        </p>
      )}
      {failure && (
        <p className="sg-field__error" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
}

/** One polyclip: its operation, its contour kind, then the contour. */
function Polyclip({
  owner,
  map,
  locked,
  policy,
}: {
  owner: string;
  map: YAMLMap;
  locked: string | undefined;
  policy: AliasPolicy;
}) {
  const keys = map.items.map((p) => (isScalar(p.key) ? String(p.key.value) : ''));
  const both = keys.includes('circle') && keys.includes('vertices');
  const contour = keys.includes('circle')
    ? 'circle'
    : keys.includes('vertices')
      ? 'vertices'
      : undefined;
  const item: FormSection = {
    title: 'polyclip',
    spec: 'clip',
    base: map,
    prefix: [],
    schema: { operation: OPERATION },
  };
  const lock = locked ? { locked } : {};
  return (
    <>
      <ParamField
        owner={owner}
        section={item}
        name="operation"
        spec={OPERATION}
        policy={policy}
        {...lock}
      />
      {both ? (
        <p className="sg-field__note">
          <code>circle</code> and <code>vertices</code> are exclusive: edit it in the YAML tab.
        </p>
      ) : (
        <KindSelect
          owner={owner}
          section={item}
          choice={{
            ...CONTOUR,
            ...(contour
              ? { current: contour }
              : { none: '(none)', missing: 'missing contour (`circle` or `vertices`)' }),
          }}
          policy={policy}
          {...lock}
        />
      )}
      {!both &&
        contour === 'circle' &&
        Object.entries(CIRCLE).map(([name, spec]) => (
          <ParamField
            key={name}
            owner={owner}
            section={{ ...item, prefix: ['circle'], schema: CIRCLE }}
            name={name}
            spec={spec}
            policy={policy}
            {...lock}
          />
        ))}
      {!both && contour === 'vertices' && (
        <VerticesTable owner={owner} map={map} policy={policy} {...lock} />
      )}
    </>
  );
}

/**
 * An optional structured key (e.g. `normal_map`): absent, a note says that
 * typing adds it; present, a button removes it whole, so that Solstice runs
 * without it.
 */
function OptionalKey({
  section,
  path,
  locked,
  policy,
}: {
  section: FormSection;
  path: string[];
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const [failure, setFailure] = useState<string | null>(null);
  const key = path[path.length - 1] ?? '';
  const state = readMap(section.base, path.slice(0, -1), policy.shared);
  if (state.kind !== 'map') return null;
  const present = getValue(state.map, key) !== undefined;
  if (!present) {
    return (
      <p className="sg-field__note sg-optional">
        No <code>{key}</code>
        {locked ? '.' : ': type a value to add one.'}
      </p>
    );
  }
  if (locked) return null;
  const remove = () => {
    const { file } = store.getState();
    if (!file) return;
    try {
      const patches = removeKey(file.yaml.text, section.base, path, policy.shared);
      if (patches.length > 0) store.getState().edit(patches, { label: `Remove ${key}` });
      setFailure(null);
    } catch (e) {
      setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
    }
  };
  return (
    <p className="sg-field__note sg-optional">
      <button type="button" onClick={remove}>
        Remove {key}
      </button>
      {failure && (
        <span className="sg-field__error" role="alert">
          {' '}
          {failure}
        </span>
      )}
    </p>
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
  const lengths = sections.some(
    (s) => s.clip || Object.values(s.schema).some((p) => p.unit === 'length'),
  );
  return (
    <form className="sg-form" onSubmit={(e) => e.preventDefault()} aria-label="Parameters">
      {/* Lengths are free in Solstice (spec: #units): never "metres". */}
      {lengths && <p className="sg-form__units">Lengths: scene unit (usually m)</p>}
      {sections.map((section) => (
        <fieldset key={`${section.title}:${section.prefix.join('.')}`} className="sg-form__section">
          <legend>
            {section.title}{' '}
            <a href={specLink(section.spec)} target="_blank" rel="noreferrer">
              spec
            </a>
          </legend>
          {section.reference && (
            <ReferenceSelect
              owner={owner}
              section={section}
              {...section.reference}
              label={section.reference.path[section.reference.path.length - 1] ?? ''}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
          {section.sides && (
            <SidesSelect
              owner={owner}
              section={section}
              path={section.sides}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
          {section.choice && (
            <KindSelect
              owner={owner}
              section={section}
              choice={section.choice}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
          {Object.entries(section.schema).map(([name, spec]) => (
            <ParamField
              key={name}
              owner={owner}
              section={section}
              name={name}
              spec={spec}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          ))}
          {section.optional && (
            <OptionalKey
              section={section}
              path={section.optional}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
          {section.clip && (
            <ClipList
              owner={owner}
              section={section}
              clip={section.clip}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
        </fieldset>
      ))}
    </form>
  );
}
