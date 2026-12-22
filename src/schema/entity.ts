import type { Document, YAMLMap } from 'yaml';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { identifierError } from './anchor';
import { readParams, type ParamSchema } from './params';

/**
 * Entity data (spec: solstice-format.md#entity, `solparser_entity.c`).
 * Payloads, anchors, transform and children are read by their own readers.
 */
export const ENTITY: ParamSchema = {
  name: {
    help: "Unique among its siblings, without dot, space or tabulation. An identifier joins the ancestors' names with dots: tower.receiver.",
    type: 'string',
    required: true,
    identifier: { reserved: ['self'] },
    spec: 'entity',
  },
  // D3: required with a geometry, forbidden otherwise (checked below).
  primary: {
    help: '1 for a geometry directly lit by the sun and used to concentrate it, such as a primary mirror; 0 otherwise. The right value makes simulations converge faster.',
    type: 'int',
    min: { value: 0 },
    max: { value: 1 },
    spec: 'entity',
  },
  geometry: { type: 'external', spec: 'geometry' },
  x_pivot: { type: 'external', spec: 'pivots' },
  zx_pivot: { type: 'external', spec: 'pivots' },
  anchors: { type: 'external', spec: 'anchors' },
  transform: { type: 'external', spec: 'transform' },
  children: { type: 'external', spec: 'entity' },
};

/** D4: keys of the man page's examples that the parser does not know. */
const HINTS: Record<string, string> = {
  child: 'children',
  anchor: 'anchors',
  pivot: 'x_pivot or zx_pivot, directly in the entity',
};

const PAYLOADS = ['geometry', 'x_pivot', 'zx_pivot'] as const;

/** Name of an entity as written, if it has one. */
export function entityName(doc: Document, map: YAMLMap): string | undefined {
  const raw = getValue(map, 'name');
  return raw === undefined ? undefined : scalarText(deref(doc, raw).node);
}

/**
 * Validate the keys of one entity: known keys, `name`, `primary`, at most
 * one payload. Sibling names and pivot nesting are checked by the caller.
 */
export function readEntity(doc: Document, map: YAMLMap, context: string): Diagnostic[] {
  const out = readParams(doc, map, ENTITY, context).diagnostics;
  for (const d of out) {
    const key = /unknown parameter `([^`]+)`/.exec(d.message)?.[1];
    if (key && HINTS[key]) d.message += ` (did you mean ${HINTS[key]}?)`;
  }
  const err = (message: string, node: unknown, spec = 'entity') => {
    const d: Diagnostic = { severity: 'error', message: `${context}: ${message}`, spec };
    const range = nodeRange(node);
    if (range) d.range = range;
    out.push(d);
  };
  const rawName = getValue(map, 'name');
  const name = entityName(doc, map);
  if (name) {
    const bad = identifierError(name);
    if (bad) err(bad, rawName);
    else if (name === 'self') err('the name `self` is reserved', rawName);
  }
  const payloads = PAYLOADS.filter((k) => getValue(map, k) !== undefined);
  if (payloads.length > 1) {
    err(`at most one of geometry, x_pivot, zx_pivot (found ${payloads.join(', ')})`, map);
  }
  const primary = getValue(map, 'primary');
  if (payloads.includes('geometry') && primary === undefined) {
    err('missing required parameter `primary` (an entity with a geometry needs it)', map);
  } else if (!payloads.includes('geometry') && primary !== undefined) {
    err('`primary` is only valid with a geometry', primary);
  }
  return out;
}
