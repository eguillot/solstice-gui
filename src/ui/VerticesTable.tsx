import { useState } from 'react';
import type { YAMLMap } from 'yaml';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { readVertices, setVertex, writeVertices, type VertexRow } from '../edit/clips';
import type { Patch } from '../edit/patch';
import { parseDecimal } from '../schema/fields';
import type { AliasPolicy } from './ParamForm';
import { historyKey } from './keys';

const AXES = ['x', 'y'] as const;
/** spec: solstice-format.md#clip — a polygon contour has at least 3 vertices. */
const MIN_VERTICES = 3;

const coordinateError = (t: string) =>
  parseDecimal(t) === undefined ? 'must be a number' : undefined;

/**
 * The `vertices` of a polyclip (spec: solstice-format.md#clip) as an x/y
 * table, in the shape's local {X, Y} plane. A cell patches its scalar
 * only; adding or removing a vertex rewrites the list in its own style.
 */
export function VerticesTable({
  owner,
  map,
  locked,
  policy,
}: {
  /** Outline id of the selection and the polyclip: keys the undo merges and the ids. */
  owner: string;
  map: YAMLMap;
  locked?: string;
  policy: AliasPolicy;
}) {
  const store = useAppStoreApi();
  const doc = useAppStore((s) => s.file?.yaml.doc);
  const state = readVertices(map, policy.shared);
  // Through `*alias`: the anchored list, shown read-only until a policy is chosen.
  const seen = state.kind === 'alias' && doc ? readVertices(map, doc) : state;
  const rows: VertexRow[] = seen.kind === 'list' ? seen.rows : [];
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<VertexRow>(['', '']);
  const [failure, setFailure] = useState<string | null>(null);
  const id = `sg-vertices-${owner}`.replace(/[^\w-]/g, '_');

  const reason =
    locked ??
    (state.kind === 'alias'
      ? `shared through *${state.alias}`
      : state.kind === 'complex'
        ? `${state.why}: edit it in the YAML tab`
        : state.kind === 'invalid'
          ? 'not a list of [x, y]: edit it in the YAML tab'
          : undefined);

  const shown = rows.map((r, i) =>
    AXES.map((_, c) => drafts[`${i}:${c}`] ?? r[c as 0 | 1]),
  ) as VertexRow[];

  const run = (label: string, make: (text: string) => Patch[], mergeKey?: string) => {
    const apply = () => {
      const current = store.getState().file;
      if (!current) return;
      try {
        const patches = make(current.yaml.text);
        if (patches.length > 0)
          store.getState().edit(patches, { label, ...(mergeKey ? { mergeKey } : {}) });
        setFailure(null);
      } catch (e) {
        setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
      }
    };
    // A cell being typed waits for a pause in a large scene.
    if (mergeKey) store.getState().writeTyped(mergeKey, apply);
    else apply();
  };

  const editCell = (i: number, c: 0 | 1, value: string) => {
    setDrafts((d) => ({ ...d, [`${i}:${c}`]: value }));
    if (coordinateError(value)) return;
    run(
      `Set vertex ${i + 1} ${AXES[c]}`,
      (text) => setVertex(text, map, i, c, value, policy.shared),
      `vertices:${owner}:${i}:${c}`,
    );
  };

  const write = (next: readonly VertexRow[], label: string) => {
    setDrafts({});
    run(label, (text) => writeVertices(text, map, next, policy.shared));
  };

  const addable = added.every((t) => coordinateError(t) === undefined);
  const errors = shown.flatMap((r, i) =>
    r.flatMap((t, c) => {
      const e = coordinateError(t);
      return e ? [`vertex ${i + 1} ${AXES[c]}: ${e}`] : [];
    }),
  );
  if (rows.length < MIN_VERTICES && seen.kind === 'list')
    errors.push(`at least ${MIN_VERTICES} vertices (${rows.length} now)`);

  const historyKeys = (e: React.KeyboardEvent) => {
    const action = historyKey(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    setDrafts({});
    if (action === 'undo') store.getState().undo();
    else store.getState().redo();
  };

  return (
    <div className="sg-spectrum sg-vertices" id={id}>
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
      {reason && state.kind !== 'alias' && !locked && <p className="sg-field__note">{reason}.</p>}
      {seen.kind === 'list' && (
        <table className="sg-spectrum__table" aria-label="vertices">
          <thead>
            <tr>
              <th scope="col">x</th>
              <th scope="col">y</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {AXES.map((axis, c) => (
                  <td key={axis}>
                    <input
                      className={`sg-input${coordinateError(r[c as 0 | 1]) ? ' sg-input--invalid' : ''}`}
                      type="text"
                      inputMode="decimal"
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={`vertex ${i + 1} ${axis}`}
                      aria-invalid={coordinateError(r[c as 0 | 1]) ? true : undefined}
                      title={reason}
                      value={r[c as 0 | 1]}
                      readOnly={reason !== undefined}
                      onChange={(e) => editCell(i, c as 0 | 1, e.target.value)}
                      onBlur={() =>
                        setDrafts((d) =>
                          Object.fromEntries(Object.entries(d).filter(([k]) => k !== `${i}:${c}`)),
                        )
                      }
                      onKeyDown={historyKeys}
                    />
                  </td>
                ))}
                <td>
                  {/* Down to 3 vertices only: fewer is an error (spec: #clip). */}
                  {!reason && rows.length > MIN_VERTICES && (
                    <button
                      type="button"
                      aria-label={`Remove vertex ${i + 1}`}
                      onClick={() =>
                        write(
                          rows.filter((_, j) => j !== i),
                          `Remove vertex ${i + 1}`,
                        )
                      }
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!reason && (
              <tr>
                {AXES.map((axis, c) => (
                  <td key={axis}>
                    <input
                      className={`sg-input${added[c as 0 | 1] !== '' && coordinateError(added[c as 0 | 1]) ? ' sg-input--invalid' : ''}`}
                      type="text"
                      inputMode="decimal"
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={`new vertex ${axis}`}
                      placeholder={axis}
                      value={added[c as 0 | 1]}
                      onChange={(e) =>
                        setAdded((a) => (c === 0 ? [e.target.value, a[1]] : [a[0], e.target.value]))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && addable) {
                          e.preventDefault();
                          write([...rows, added], `Add vertex ${rows.length + 1}`);
                          setAdded(['', '']);
                        }
                      }}
                    />
                  </td>
                ))}
                <td>
                  <button
                    type="button"
                    aria-label="Add the vertex"
                    disabled={!addable}
                    onClick={() => {
                      write([...rows, added], `Add vertex ${rows.length + 1}`);
                      setAdded(['', '']);
                    }}
                  >
                    +
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {errors.length > 0 && (
        <p className="sg-field__error" role="alert">
          {errors.join('; ')}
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
