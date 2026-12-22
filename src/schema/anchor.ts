import { isSeq, type Document } from 'yaml';
import type { Vec3 } from '../geometry/transform';
import { deref, getValue, nodeRange } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { identifierError } from './fields';
import { asMap, readParams, type ParamSchema } from './params';
import { FOCALS } from './shapes';

/**
 * Entity anchors: named points in the entity frame, targets of pivots.
 * Rules of `parse_anchor` / `parse_anchors` / `anchor_register_name`
 * (solstice `src/parser/solparser_entity.c`).
 * spec: solstice-format.md#anchors
 */

/** `position` and `hyperboloid_image_focals` are the two position descriptors: exactly one. */
export const ANCHOR: ParamSchema = {
  // `self` is not reserved for anchors: the parser checks entity names only.
  name: {
    help: 'Unique among the anchors of its entity, without dot, space or tabulation.',
    type: 'string',
    required: true,
    identifier: {},
    spec: 'anchors',
  },
  position: {
    help: 'Position of the anchor in the frame of its entity.',
    type: 'real3',
    unit: 'length',
    spec: 'anchors',
  },
  hyperboloid_image_focals: { type: 'external', spec: 'anchors' },
};

/** Neither position descriptor: also the form's message on `position`. */
export const POSITION_MISSING =
  'the position description is missing (`position` or `hyperboloid_image_focals`)';

export interface Anchor {
  /** Index in the `anchors` list. */
  index: number;
  name: string;
  /** Position in the entity frame. */
  position: Vec3;
}

export interface AnchorsResult {
  anchors: Anchor[];
  diagnostics: Diagnostic[];
}

export { identifierError } from './fields';

/** Read an entity's `anchors` list. Invalid anchors are reported and left out. */
export function readAnchors(doc: Document, raw: unknown, context: string): AnchorsResult {
  const diagnostics: Diagnostic[] = [];
  const err = (message: string, node: unknown) => {
    const d: Diagnostic = { severity: 'error', message: `${context}: ${message}`, spec: 'anchors' };
    const range = nodeRange(node);
    if (range) d.range = range;
    diagnostics.push(d);
  };
  const list = deref(doc, raw).node;
  if (!isSeq(list)) {
    err('`anchors` must be a list of anchors', list ?? raw);
    return { anchors: [], diagnostics };
  }
  const anchors: Anchor[] = [];
  const names = new Set<string>();
  list.items.forEach((item, index) => {
    const m = asMap(doc, item, `${context} anchor`, 'anchors');
    diagnostics.push(...m.diagnostics);
    if (!m.map) return;
    const map = m.map;
    const r = readParams(doc, map, ANCHOR, `${context} anchor`);
    diagnostics.push(...r.diagnostics);
    let ok = !r.diagnostics.some((d) => d.severity === 'error');

    const name = typeof r.values.name === 'string' ? r.values.name : undefined;
    const label = name === undefined ? `anchor ${index}` : `anchor \`${name}\``;
    if (name !== undefined) {
      const bad = identifierError(name);
      if (bad) {
        err(bad, getValue(map, 'name'));
        ok = false;
      } else if (names.has(name)) {
        err(`an anchor named \`${name}\` is already defined in this entity`, map);
        ok = false;
      } else names.add(name);
    }

    let position: Vec3 | undefined;
    const pos = r.values.position;
    if (Array.isArray(pos)) position = [pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0];
    const rawFocals = getValue(map, 'hyperboloid_image_focals');
    if (rawFocals !== undefined) {
      if (position) {
        err(`${label}: the position description is already defined`, map);
        ok = false;
      }
      const f = asMap(doc, rawFocals, `${context} ${label} hyperboloid_image_focals`, 'anchors');
      diagnostics.push(...f.diagnostics);
      if (f.map) {
        const fr = readParams(doc, f.map, FOCALS, `${context} ${label} hyperboloid_image_focals`);
        diagnostics.push(...fr.diagnostics);
        // `real` is validated but unused: the anchor is the image focal point (Q7).
        if (typeof fr.values.image === 'number') position = [0, 0, fr.values.image];
        else ok = false;
      } else ok = false;
    } else if (getValue(map, 'position') === undefined) {
      err(`${label}: ${POSITION_MISSING}`, map);
      ok = false;
    }
    if (ok && name !== undefined && position) anchors.push({ index, name, position });
  });
  return { anchors, diagnostics };
}
