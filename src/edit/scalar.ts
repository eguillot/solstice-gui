import { isMap, isScalar, isSeq, parseDocument, Scalar } from 'yaml';
import { PARSE_OPTIONS } from '../yaml/load';

/**
 * A string written as a YAML scalar that reads back as the same text, where
 * it stands (ADR 0002). Solstice reads a string parameter by its scalar's
 * text (spec: solstice-format.md#yaml-dialect), so `room,v2.stl` must stay
 * one path, even inside a flow mapping where a plain `,` ends the value.
 */

/**
 * Whether `text`, unquoted, reads back as one plain scalar whose source is
 * `text` itself, in a flow collection (`flow`) or a block mapping. Checked by
 * parsing it where it would stand, so every indicator, comment and flow
 * character is covered by the YAML reader itself.
 */
export function plainReadsBack(text: string, flow: boolean): boolean {
  if (text === '' || text !== text.trim() || /[\r\n]/.test(text)) return false;
  const doc = parseDocument(flow ? `[${text}]` : `k: ${text}\n`, PARSE_OPTIONS);
  if (doc.errors.length > 0) return false;
  const c = doc.contents;
  const node =
    flow && isSeq(c) && c.items.length === 1
      ? c.items[0]
      : !flow && isMap(c) && c.items.length === 1
        ? c.items[0]?.value
        : undefined;
  return isScalar(node) && node.type === Scalar.PLAIN && node.source === text;
}

/**
 * `text` as a scalar in the style of the one it replaces (`style`, none for
 * a new key): single quotes stay single without a line break; double quotes
 * stay double; plain stays plain when it reads back the same, else double
 * quotes. Block scalars (`|`, `>`) are not produced: a form value is one line.
 */
export function stringScalar(
  text: string,
  style: Scalar['type'] | undefined,
  flow: boolean,
): string {
  if (style === Scalar.QUOTE_SINGLE && !/[\r\n]/.test(text)) {
    return `'${text.replaceAll("'", "''")}'`;
  }
  if (
    style !== Scalar.QUOTE_DOUBLE &&
    style !== Scalar.QUOTE_SINGLE &&
    plainReadsBack(text, flow)
  ) {
    return text;
  }
  return JSON.stringify(text);
}
