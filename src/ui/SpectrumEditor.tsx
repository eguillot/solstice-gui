import { useRef, useState } from 'react';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { readSpectrum, setPoint, writeSpectrum, type SpectrumState } from '../edit/spectrum';
import type { FormSection } from '../schema/forms';
import { parseDecimal } from '../schema/fields';
import type { ParamSpec } from '../schema/params';
import {
  checkRows,
  dataSpec,
  looksLikeNanometres,
  parseTable,
  toMicrometres,
  toTsv,
  type ParsedTable,
  type SpectrumRow,
} from '../schema/spectrumTable';
import type { AliasPolicy } from './ParamForm';
import { historyKey } from './keys';

interface Props {
  owner: string;
  section: FormSection;
  name: string;
  spec: ParamSpec;
  state: SpectrumState;
  locked?: string;
  policy: AliasPolicy;
}

/**
 * A spectrum (`<spectrum-data-list>`) as a wavelength/data table. Points
 * are mostly pasted from a spreadsheet or imported from a file (one undo
 * step); a cell can be fixed by hand (only its scalar changes). A small
 * read-only chart shows the points against the bounds of their use.
 */
export function SpectrumEditor({ owner, section, name, spec, state, locked, policy }: Props) {
  const store = useAppStoreApi();
  const path = [...section.prefix, name];
  const doc = useAppStore((s) => s.file?.yaml.doc);
  // Through `*alias`: the anchored list, shown read-only until a policy is chosen.
  const seen = state.kind === 'alias' && doc ? readSpectrum(section.base, path, doc) : state;
  const rows: SpectrumRow[] = seen.kind === 'list' ? seen.rows : [];
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<(ParsedTable & { micrometres: boolean }) | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const id = `sg-spectrum-${owner}-${path.join('-')}`.replace(/[^\w-]/g, '_');

  const reason =
    locked ??
    (state.kind === 'alias'
      ? `shared through *${state.alias}`
      : state.kind === 'complex'
        ? `${state.why}: edit it in the YAML tab`
        : state.kind === 'invalid'
          ? 'not a list here: edit it in the YAML tab'
          : undefined);

  const shown = rows.map((r, i) => ({
    wavelength: drafts[`${i}:wavelength`] ?? r.wavelength,
    data: drafts[`${i}:data`] ?? r.data,
  }));
  const errors = checkRows(shown, spec);

  const run = (
    label: string,
    make: (text: string) => ReturnType<typeof writeSpectrum>,
    mergeKey?: string,
  ) => {
    const apply = () => {
      const current = store.getState().file;
      if (!current) return;
      try {
        const patches = make(current.yaml.text);
        if (patches.length > 0) {
          store.getState().edit(patches, { label, ...(mergeKey ? { mergeKey } : {}) });
        }
        setFailure(null);
      } catch (e) {
        setFailure(`${e instanceof Error ? e.message : String(e)}: edit it in the YAML tab`);
      }
    };
    // A cell being typed waits for a pause in a large scene.
    if (mergeKey) store.getState().writeTyped(mergeKey, apply);
    else apply();
  };

  const write = (next: readonly SpectrumRow[], label: string) =>
    run(label, (text) => writeSpectrum(text, section.base, path, next, policy.shared));

  const editCell = (i: number, field: 'wavelength' | 'data', value: string) => {
    const k = `${i}:${field}`;
    setDrafts((d) => ({ ...d, [k]: value }));
    const next = shown.map((r, j) => (j === i ? { ...r, [field]: value } : r));
    if (checkRows(next, spec)[i]?.[field]) return;
    run(
      `Set ${name} point ${i + 1}`,
      (text) => setPoint(text, section.base, path, i, field, value, policy.shared),
      `spectrum:${owner}:${path.join('.')}:${k}`,
    );
  };

  const read = (text: string) => {
    const t = parseTable(text);
    setPending({ ...t, micrometres: looksLikeNanometres(t.rows) });
  };
  const incoming = pending
    ? pending.micrometres
      ? toMicrometres(pending.rows)
      : pending.rows
    : [];
  const apply = (mode: 'replace' | 'append') => {
    const next = mode === 'replace' ? incoming : [...rows, ...incoming];
    write(next, mode === 'replace' ? `Paste ${name}` : `Append to ${name}`);
    setPending(null);
    setDrafts({});
  };
  const pendingErrors = pending
    ? checkRows(rows.length > 0 ? [...rows, ...incoming] : incoming, spec).filter(
        (e) => e.wavelength || e.data,
      ).length
    : 0;
  const replaceErrors = pending
    ? checkRows(incoming, spec).filter((e) => e.wavelength || e.data).length
    : 0;

  return (
    <div className="sg-spectrum" id={id}>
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
      {reason && state.kind !== 'alias' && <p className="sg-field__note">{reason}.</p>}
      {rows.length > 0 && <SpectrumPreview rows={shown} spec={spec} />}
      {seen.kind === 'list' && (
        <table
          className="sg-spectrum__table"
          aria-label={`${name} points`}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            // One cell: an ordinary paste. Several: a table to import.
            if (reason || !/[\n\t;]/.test(text.trim())) return;
            e.preventDefault();
            read(text);
          }}
        >
          <thead>
            <tr>
              <th scope="col">wavelength (µm)</th>
              <th scope="col">data</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {(['wavelength', 'data'] as const).map((f) => (
                  <td key={f}>
                    <input
                      className={`sg-input${errors[i]?.[f] ? ' sg-input--invalid' : ''}`}
                      type="text"
                      inputMode="decimal"
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={`${name} ${f} ${i + 1}`}
                      aria-invalid={errors[i]?.[f] ? true : undefined}
                      title={errors[i]?.[f] ?? reason}
                      value={r[f]}
                      readOnly={reason !== undefined}
                      onChange={(e) => editCell(i, f, e.target.value)}
                      onBlur={() =>
                        setDrafts((d) =>
                          Object.fromEntries(Object.entries(d).filter(([k]) => k !== `${i}:${f}`)),
                        )
                      }
                      onKeyDown={(e) => {
                        const action = historyKey(e);
                        if (!action) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDrafts({});
                        if (action === 'undo') store.getState().undo();
                        else store.getState().redo();
                      }}
                    />
                  </td>
                ))}
                <td>
                  {/* The last point stays: Solstice rejects an empty list (Q16). */}
                  {!reason && rows.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${name} point ${i + 1}`}
                      onClick={() => {
                        setDrafts({});
                        write(
                          rows.filter((_, j) => j !== i),
                          `Remove ${name} point ${i + 1}`,
                        );
                      }}
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {errors.some((e) => e.wavelength || e.data) && (
        <p className="sg-field__error" role="alert">
          {errors
            .map((e, i) =>
              [e.wavelength, e.data].filter(Boolean).map((m) => `point ${i + 1}: ${m}`),
            )
            .flat()
            .join('; ')}
        </p>
      )}
      {!reason && (
        <div className="sg-spectrum__actions">
          <div className="sg-spectrum__paste">
            <textarea
              aria-label={`Paste ${name} from a spreadsheet`}
              placeholder="Paste two columns: wavelength, data"
              rows={1}
              value=""
              onChange={(e) => read(e.target.value)}
              onPaste={(e) => {
                e.preventDefault();
                read(e.clipboardData.getData('text'));
              }}
            />
          </div>
          <button type="button" onClick={() => file.current?.click()}>
            Import file…
          </button>
          <input
            ref={file}
            type="file"
            accept=".csv,.tsv,.txt,.dat,text/plain,text/csv"
            hidden
            aria-label={`Import ${name} from a file`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void f.text().then(read);
            }}
          />
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(toTsv(rows)).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copied' : 'Copy as TSV'}
            </button>
          )}
        </div>
      )}
      {pending && (
        <div className="sg-spectrum__import" role="group" aria-label={`Import into ${name}`}>
          <p>
            {pending.rows.length} point(s) read
            {pending.header ? (
              <>
                , header skipped (<code>{pending.header}</code>)
              </>
            ) : null}
            .
          </p>
          {pending.errors.length > 0 && (
            <ul className="sg-field__error">
              {pending.errors.slice(0, 5).map((e) => (
                <li key={e.line}>
                  line {e.line}: {e.message}
                </li>
              ))}
              {pending.errors.length > 5 && <li>… {pending.errors.length - 5} more</li>}
            </ul>
          )}
          {looksLikeNanometres(pending.rows) && (
            <label className="sg-spectrum__unit">
              <input
                type="checkbox"
                checked={pending.micrometres}
                onChange={(e) => setPending({ ...pending, micrometres: e.target.checked })}
              />{' '}
              Wavelengths above 100 look like nm: convert to µm (÷ 1000)
            </label>
          )}
          {replaceErrors > 0 && (
            <p className="sg-field__error">
              {checkRows(incoming, spec)
                .flatMap((e, k) =>
                  [e.wavelength, e.data].filter(Boolean).map((m) => `point ${k + 1}: ${m}`),
                )
                .slice(0, 3)
                .join('; ')}
              {replaceErrors > 3 ? '; …' : ''}. Fix the source, then paste it again.
            </p>
          )}
          {replaceErrors === 0 && pendingErrors > 0 && rows.length > 0 && (
            <p className="sg-field__note">Appending would repeat a wavelength of the list.</p>
          )}
          <div className="sg-spectrum__actions">
            <button
              type="button"
              disabled={incoming.length === 0 || replaceErrors > 0}
              onClick={() => apply('replace')}
            >
              Replace {rows.length > 0 ? `the ${rows.length} point(s)` : ''}
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                disabled={incoming.length === 0 || pendingErrors > 0}
                title={pendingErrors > 0 ? `${pendingErrors} problem(s) once appended` : undefined}
                onClick={() => apply('append')}
              >
                Append
              </button>
            )}{' '}
            <button type="button" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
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
 * Read-only chart of the points, sorted by wavelength as the parser does,
 * with the bounds of the use (e.g. [0, 1] for a reflectivity) dashed.
 */
export function SpectrumPreview({ rows, spec }: { rows: readonly SpectrumRow[]; spec: ParamSpec }) {
  const pts = rows
    .map((r) => [parseDecimal(r.wavelength), parseDecimal(r.data)] as const)
    .filter((p): p is readonly [number, number] => p[0] !== undefined && p[1] !== undefined)
    .sort((a, b) => a[0] - b[0]);
  if (pts.length === 0) return null;
  const W = 200;
  const H = 70;
  const pad = 4;
  const bounds = dataSpec(spec);
  const lo = Math.min(bounds.min?.value ?? 0, ...pts.map((p) => p[1]));
  const hiData = Math.max(...pts.map((p) => p[1]));
  const hi = Math.max(bounds.max?.value ?? hiData, hiData) || 1;
  const x0 = pts[0]?.[0] ?? 0;
  const x1 = pts[pts.length - 1]?.[0] ?? 1;
  const x = (v: number) => pad + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * pad);
  const y = (v: number) => H - pad - ((v - lo) / (hi - lo || 1)) * (H - 2 * pad);
  const line = pts.map(([a, b]) => `${x(a).toFixed(1)},${y(b).toFixed(1)}`).join(' ');
  return (
    <svg
      className="sg-spectrum__preview"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${pts.length} point(s) from ${x0} to ${x1} µm, data from ${Math.min(...pts.map((p) => p[1]))} to ${hiData}`}
    >
      {[bounds.min?.value, bounds.max?.value].map(
        (b, i) =>
          b !== undefined && (
            <line
              key={i}
              className="sg-spectrum__bound"
              x1={pad}
              x2={W - pad}
              y1={y(b)}
              y2={y(b)}
            />
          ),
      )}
      <polyline className="sg-spectrum__line" points={line} />
      {pts.map(([a, b], i) => (
        <circle key={i} className="sg-spectrum__point" cx={x(a)} cy={y(b)} r={1.5} />
      ))}
      <text className="sg-spectrum__label" fontSize={6} x={pad} y={H - 1}>
        {x0}
      </text>
      <text className="sg-spectrum__label" fontSize={6} x={W - pad} y={H - 1} textAnchor="end">
        {x1} µm
      </text>
      <text className="sg-spectrum__label" fontSize={6} x={pad} y={pad + 5}>
        {hi}
      </text>
    </svg>
  );
}
