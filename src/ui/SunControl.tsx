import { useState } from 'react';
import { useAppStore } from '../app/storeContext';
import { azimuthError, elevationError, sunOption, type SunAngles } from '../geometry/sun';
import { parseDecimal } from '../schema/fields';

const FIELDS = [
  { key: 'azimuth', max: 359, error: azimuthError },
  { key: 'elevation', max: 90, error: elevationError },
] as const;

/**
 * The sun direction of the run (spec: solstice-format.md#sun): azimuth and
 * elevation in degrees, as `solstice -D` takes them. It is not written to
 * the file: Solstice reads it on the command line, shown here to copy.
 */
export function SunControl() {
  const sun = useAppStore((s) => s.sun);
  const setSun = useAppStore((s) => s.setSun);
  const [drafts, setDrafts] = useState<Record<string, string> | null>(null);
  const shown = (k: keyof SunAngles) => drafts?.[k] ?? (sun ? String(sun[k]) : '');
  const errorOf = (k: keyof SunAngles, text: string): string | undefined => {
    if (text.trim() === '') return undefined;
    const v = parseDecimal(text);
    if (v === undefined) return `${k} must be a number`;
    return FIELDS.find((f) => f.key === k)?.error(v);
  };

  const change = (k: keyof SunAngles, text: string) => {
    const next = { azimuth: shown('azimuth'), elevation: shown('elevation'), [k]: text };
    setDrafts(next);
    if (next.azimuth.trim() === '' && next.elevation.trim() === '') {
      setSun(null, { typing: true });
      return;
    }
    const azimuth = parseDecimal(next.azimuth);
    const elevation = parseDecimal(next.elevation);
    if (azimuth === undefined || elevation === undefined) return;
    if (azimuthError(azimuth) || elevationError(elevation)) return;
    setSun({ azimuth, elevation }, { typing: true });
  };

  const blank = FIELDS.filter((f) => shown(f.key).trim() === '').length;
  // One angle typed, the other emptied: the store keeps the last direction until both are set.
  const incomplete = blank === 1;
  const errors = FIELDS.map((f) => errorOf(f.key, shown(f.key))).filter(Boolean);
  if (incomplete) errors.push('both angles are needed');
  return (
    <fieldset
      className="sg-sun"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrafts(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') setSun(sun); // turns the pivots now, not at the pause
      }}
    >
      <legend>Sun direction</legend>
      {FIELDS.map(({ key, max }) => (
        <div key={key} className="sg-sun__row">
          <label htmlFor={`sg-sun-${key}`}>{key}</label>
          <input
            id={`sg-sun-${key}`}
            className={`sg-input${errorOf(key, shown(key)) ? ' sg-input--invalid' : ''}`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={shown(key)}
            placeholder="unset"
            aria-invalid={errorOf(key, shown(key)) ? true : undefined}
            onChange={(e) => change(key, e.target.value)}
          />
          <span className="sg-sun__unit" aria-hidden>
            °
          </span>
          <input
            type="range"
            min={0}
            max={max}
            step={1}
            aria-label={`${key} slider`}
            // Until both angles are typed, there is nothing to slide.
            disabled={!sun}
            value={sun ? sun[key] : 0}
            onChange={(e) => change(key, e.target.value)}
          />
        </div>
      ))}
      {errors.length > 0 && (
        <p className="sg-sun__error" role="alert">
          {errors.join('; ')}
        </p>
      )}
      <p className="sg-sun__note">
        {sun && !incomplete ? (
          <>
            Not in the file: <code>solstice {sunOption(sun)}</code>
          </>
        ) : (
          <>
            Not in the file: Solstice takes it as <code>-D azimuth,elevation</code>.
          </>
        )}
      </p>
    </fieldset>
  );
}
