import { useId, useState } from 'react';
import { whileLoading } from '../app/loading';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { setHeliostats, type Heliostat, type Refused } from '../edit/heliostats';
import { NAMED, numberText, stateLabel, type OffState, type Toward } from '../edit/stateBlocks';
import type { Vec3 } from '../geometry/transform';
import { findNode } from '../model/outline';
import { parseDecimal } from '../schema/fields';
import type { LoadedYaml } from '../yaml/load';

const CHOICES = { on: 'On', standby: 'Standby', disabled: 'Disabled' } as const;
type Choice = keyof typeof CHOICES;
type Rest = keyof typeof NAMED;
const RESTS: Record<Rest, string> = {
  up: 'up (flat)',
  down: 'down (flat)',
  north: 'north, +Y (vertical)',
  south: 'south, −Y (vertical)',
  east: 'east, +X (vertical)',
  west: 'west, −X (vertical)',
};
const TOWARD: readonly Toward[] = ['up', 'down', 'left', 'right'];
const isRest = (v: string): v is Rest => v in RESTS;
type Texts = readonly [string, string, string];
const EMPTY: Texts = ['', '', ''];

/** What the form holds, as typed. */
interface Draft {
  choice: Choice | null;
  by: 'point' | 'angle';
  point: Texts;
  angle: string;
  toward: Toward;
  rest: Rest | 'other';
  normal: Texts;
}

const textsOf = (v: Vec3): Texts => [numberText(v[0]), numberText(v[1]), numberText(v[2])];

function withState(draft: Draft, state: OffState): Draft {
  if (state.state === 'disabled') {
    const normal = textsOf(state.normal);
    const rest = (Object.keys(NAMED) as Rest[]).find(
      (name) => textsOf(NAMED[name]).join() === normal.join(),
    );
    return { ...draft, rest: rest ?? 'other', normal };
  }
  return 'position' in state
    ? { ...draft, by: 'point', point: textsOf(state.position) }
    : { ...draft, by: 'angle', angle: numberText(state.angle), toward: state.toward };
}

/** The form for `shown`, with the values that heliostats of the file already have. */
function draftOf(shown: readonly Heliostat[], all: readonly Heliostat[]): Draft {
  const [first] = shown;
  const label = (h: Heliostat) => (h.state ? stateLabel(h.state) : 'on');
  const same = first && shown.every((h) => label(h) === label(first));
  let draft: Draft = {
    choice: same ? (first.state?.state ?? 'on') : null,
    by: shown.some((h) => h.aims === 'direction') ? 'angle' : 'point',
    point: EMPTY,
    angle: '',
    toward: 'down',
    rest: 'up',
    normal: EMPTY,
  };
  for (const h of all) if (h.state && h.aims === first?.aims) draft = withState(draft, h.state);
  return same && first.state ? withState(draft, first.state) : draft;
}

function vectorOf(texts: Texts): Vec3 | undefined {
  const [x, y, z] = texts.map(parseDecimal);
  return x === undefined || y === undefined || z === undefined ? undefined : [x, y, z];
}

/** The state asked for; undefined while a value is missing or is not a number. */
function stateOf(d: Draft): OffState | null | undefined {
  if (d.choice === null) return undefined;
  if (d.choice === 'on') return null;
  if (d.choice === 'disabled') {
    const normal = d.rest === 'other' ? vectorOf(d.normal) : NAMED[d.rest];
    return normal && { state: 'disabled', normal };
  }
  if (d.by === 'point') {
    const position = vectorOf(d.point);
    return position && { state: 'standby', position };
  }
  const angle = parseDecimal(d.angle);
  return angle === undefined ? undefined : { state: 'standby', angle, toward: d.toward };
}

const sentence = (state: OffState | null) =>
  state ? stateLabel(state).replace(' deg ', '° ') : 'on';

/** How many heliostats are in each state: `60 on, 3 disabled`. */
function summary(all: readonly Heliostat[]): string {
  const count = (c: Choice) => all.filter((h) => (h.state?.state ?? 'on') === c).length;
  return (Object.keys(CHOICES) as Choice[])
    .filter((c) => count(c) > 0)
    .map((c) => `${count(c)} ${c}`)
    .join(', ');
}

const short = (names: readonly string[]): string =>
  names.length > 4
    ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others`
    : names.join(', ');

/** The reasons, each with the heliostats it stands for. */
function byReason(refused: readonly Refused[]): { reason: string; names: string }[] {
  const groups = new Map<string, string[]>();
  for (const { reason, name } of refused) groups.set(reason, [...(groups.get(reason) ?? []), name]);
  return [...groups].map(([reason, names]) => ({
    reason,
    names: short(names),
  }));
}

function VectorInput({
  label,
  axes,
  value,
  onChange,
}: {
  label: string;
  axes: readonly [string, string, string];
  value: Texts;
  onChange: (value: Texts) => void;
}) {
  return (
    <div className="sg-heliostat__vector" role="group" aria-label={label}>
      {axes.map((axis, i) => {
        const text = value[i] ?? '';
        const invalid = text.trim() !== '' && parseDecimal(text) === undefined;
        return (
          <input
            key={axis}
            className={`sg-input${invalid ? ' sg-input--invalid' : ''}`}
            type="text"
            inputMode="text" // the decimal pad of a phone has no minus sign
            autoComplete="off"
            spellCheck={false}
            aria-label={`${label} ${axis}`}
            aria-invalid={invalid || undefined}
            placeholder={axis}
            value={text}
            onChange={(e) => {
              const next: [string, string, string] = [...value];
              next[i] = e.target.value;
              onChange(next);
            }}
          />
        );
      })}
    </div>
  );
}

interface Outcome {
  /** The file it is about: gone with the next edit. */
  yaml: LoadedYaml | undefined;
  refused: readonly Refused[];
  state: OffState | null;
  error?: string;
}

/**
 * Turns `heliostats`, or all those of the file, on, in standby or off
 * (ADR 0010, spec: solstice-format.md#pivots).
 */
export function HeliostatPanel({ heliostats }: { heliostats?: readonly Heliostat[] }) {
  const store = useAppStoreApi();
  const field = useAppStore((s) => s.file?.field);
  const yaml = useAppStore((s) => s.file?.yaml);
  const [typed, setTyped] = useState<Draft | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const id = useId();
  const all = field?.list ?? [];
  if (!field || all.length === 0) return null;
  const shownOnes = heliostats ?? all;
  const [heliostat] = heliostats?.length === 1 ? heliostats : [];
  const draft = typed ?? draftOf(shownOnes, all);
  const change = (part: Partial<Draft>) => setTyped({ ...draft, ...part });
  const wanted = stateOf(draft);
  const aimsAway = shownOnes.some((h) => h.aims === 'direction');
  const shown = outcome?.yaml === yaml ? outcome : null;

  const apply = (ids: readonly string[] | 'all', state: OffState | null, drop = false) =>
    void whileLoading(store, () => {
      store.getState().settle();
      const { file, selection } = store.getState();
      if (!file?.field || (ids !== 'all' && file.field !== field)) return Promise.resolve();
      const { list } = file.field;
      const asked = ids === 'all' ? list.map((h) => h.id) : ids;
      try {
        const { patches, refused } = setHeliostats(file.field, asked, state, { drop });
        const what =
          asked.length === 1
            ? (list.find((h) => h.id === asked[0])?.name ?? '')
            : `${asked.length} heliostats`;
        const verb = { on: 'Turn on', standby: 'Standby', disabled: 'Disable' };
        store.getState().edit(patches, { label: `${verb[state?.state ?? 'on']} ${what}` });
        // Its lines are new, and its id can be too: a template copied, or no longer, comes before.
        const rank = list.findIndex((h) => `${selection}/`.startsWith(`${h.id}/`));
        const before = list[rank];
        const after = store.getState().file;
        const now = after?.field?.list[rank];
        if (patches.length > 0 && selection !== null && before && now) {
          const inside = now.id + selection.slice(before.id.length);
          store.getState().reveal(findNode(after.outline, inside) ? inside : now.id);
        }
        setTyped(null);
        // For "Change anyway": their ids now, as above.
        const left = refused.map((r) => {
          const at = list.findIndex((h) => h.id === r.id);
          return { ...r, id: after?.field?.list[at]?.id ?? r.id };
        });
        setOutcome({ yaml: after?.yaml, refused: left, state });
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        setOutcome({ yaml: file.yaml, refused: [], state, error });
      }
      return Promise.resolve();
    });

  const edited = shown?.refused.filter((r) => r.edited !== undefined) ?? [];
  return (
    <form
      className="sg-heliostat"
      aria-label={heliostat ? 'Heliostat' : 'Heliostats'}
      onSubmit={(e) => {
        e.preventDefault();
        if (wanted !== undefined) apply(heliostats?.map((h) => h.id) ?? 'all', wanted);
      }}
    >
      <fieldset className="sg-form__section">
        <legend>
          {heliostat
            ? `Heliostat ${heliostat.name}`
            : `${shownOnes.length} heliostats${heliostats ? ' selected' : ''}`}
        </legend>
        <p>
          {heliostat ? `Now ${sentence(heliostat.state)}` : summary(shownOnes)}
          {heliostats && !heliostat && ` (${short(heliostats.map((h) => h.name))})`}
        </p>
        <div className="sg-heliostat__choices" role="radiogroup" aria-label="State">
          {(Object.keys(CHOICES) as Choice[]).map((c) => (
            <label key={c}>
              <input
                type="radio"
                name={`${id}-state`}
                checked={draft.choice === c}
                onChange={() => change({ choice: c })}
              />
              {CHOICES[c]}
            </label>
          ))}
        </div>
        {draft.choice === 'standby' && (
          <>
            <p className="sg-props__note">Follows the sun, but aims elsewhere.</p>
            {aimsAway && (
              <select
                className="sg-input"
                aria-label="Standby aim"
                value={draft.by}
                onChange={(e) => change({ by: e.target.value === 'angle' ? 'angle' : 'point' })}
              >
                <option value="angle">turned from its direction</option>
                <option value="point">at a point</option>
              </select>
            )}
            {draft.by === 'point' ? (
              <VectorInput
                label="Standby point"
                axes={['x', 'y', 'z']}
                value={draft.point}
                onChange={(point) => change({ point })}
              />
            ) : (
              <div className="sg-heliostat__vector">
                <input
                  className="sg-input"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Standby angle in degrees"
                  placeholder="angle (°)"
                  value={draft.angle}
                  onChange={(e) => change({ angle: e.target.value })}
                />
                <select
                  className="sg-input"
                  aria-label="Standby side"
                  value={draft.toward}
                  onChange={(e) =>
                    change({ toward: TOWARD.find((t) => t === e.target.value) ?? 'down' })
                  }
                >
                  {TOWARD.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}
        {draft.choice === 'disabled' && (
          <>
            <p className="sg-props__note">At rest, mirrors facing:</p>
            <select
              className="sg-input"
              aria-label="Rest direction"
              value={draft.rest}
              onChange={(e) => change({ rest: isRest(e.target.value) ? e.target.value : 'other' })}
            >
              {(Object.keys(RESTS) as Rest[]).map((r) => (
                <option key={r} value={r}>
                  {RESTS[r]}
                </option>
              ))}
              <option value="other">another direction</option>
            </select>
            {draft.rest === 'other' && (
              <VectorInput
                label="Rest direction"
                axes={['x', 'y', 'z']}
                value={draft.normal}
                onChange={(normal) => change({ normal })}
              />
            )}
          </>
        )}
        <div className="sg-props__actions">
          {heliostats && (
            <button type="submit" disabled={wanted === undefined}>
              {heliostat ? 'Apply' : `Apply to these ${heliostats.length}`}
            </button>
          )}
          {(!heliostats || all.length > heliostats.length) && (
            <button
              type={heliostats ? 'button' : 'submit'}
              disabled={wanted === undefined}
              onClick={
                heliostats && wanted !== undefined
                  ? () => {
                      apply('all', wanted);
                    }
                  : undefined
              }
            >
              Apply to all {all.length}
            </button>
          )}
        </div>
        {shown && (shown.error !== undefined || shown.refused.length > 0) && (
          <div className="sg-heliostat__refused" role="alert">
            {shown.error !== undefined && <p className="sg-field__error">{shown.error}.</p>}
            {byReason(shown.refused).map(({ reason, names }) => (
              <p key={reason} className="sg-field__error">
                Not changed: {names}: {reason}.
              </p>
            ))}
            {edited.length > 0 && (
              <>
                <details>
                  <summary>Lines that would be lost</summary>
                  <pre className="sg-props__source">{edited.map((r) => r.edited).join('')}</pre>
                </details>
                <button
                  type="button"
                  onClick={() => {
                    apply(
                      edited.map((r) => r.id),
                      shown.state,
                      true,
                    );
                  }}
                >
                  Change {edited.length === 1 ? 'it' : 'them'} anyway
                </button>
              </>
            )}
          </div>
        )}
      </fieldset>
    </form>
  );
}
