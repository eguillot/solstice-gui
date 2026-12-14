import { isMap, isSeq, type Document } from 'yaml';
import { aliasUsage } from '../yaml/aliases';
import { anchorOf, deref, getValue } from '../yaml/nodes';

export interface Located {
  /** The node an outline id names (aliases resolved). */
  node: unknown;
  /** Aliases followed on the way, outermost first: the node's text is shared with their anchors. */
  viaAliases: string[];
  /** Anchors declared on the node or above it that aliases use: editing changes those usages too. */
  sharedAnchors: { name: string; usages: number }[];
}

/**
 * Follow an outline id (a usage path such as `0/entity/children/1/geometry/0`)
 * back to its Document node. Undefined when the path no longer exists.
 */
export function locate(doc: Document, id: string): Located | undefined {
  const usage = aliasUsage(doc);
  const out: Located = { node: doc.contents, viaAliases: [], sharedAnchors: [] };
  const visit = (raw: unknown): unknown => {
    const { node, alias } = deref(doc, raw);
    if (alias) out.viaAliases.push(alias);
    const anchor = anchorOf(node);
    const usages = anchor ? (usage.get(anchor) ?? 0) : 0;
    if (anchor && usages > 0) out.sharedAnchors.push({ name: anchor, usages });
    return node;
  };
  let node = visit(doc.contents);
  for (const segment of id.split('/')) {
    if (isSeq(node) && /^\d+$/.test(segment)) node = visit(node.items[Number(segment)]);
    else if (isMap(node)) node = visit(getValue(node, segment));
    else return undefined;
    if (node === undefined || node === null) return undefined;
  }
  out.node = node;
  return out;
}
