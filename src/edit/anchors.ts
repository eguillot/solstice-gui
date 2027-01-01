import { isAlias, isNode, visit, type Document } from 'yaml';
import { locate } from '../model/locate';
import { deref, nodeRange } from '../yaml/nodes';
import { ownAnchor } from './alias';
import { anchorNames } from './entities';
import { mentionsOf } from './originals';
import type { Patch } from './patch';

/**
 * Renaming an anchor `&name` with the aliases `*name` that refer to it
 * (spec: solstice-format.md#yaml-dialect). Not to be confused with the
 * `anchors` of an entity, which are points.
 */

/** Why `name` cannot be a new anchor of the file, if it cannot. */
export function anchorError(doc: Document, name: string): string | undefined {
  if (!/^[0-9A-Za-z_-]+$/.test(name)) {
    return name === ''
      ? 'An anchor needs a name'
      : 'An anchor name only has letters without accents, digits, `_` and `-`';
  }
  // A second `&name` would capture the aliases written after it.
  if (anchorNames(doc).has(name)) return `&${name} is already in the file`;
  return undefined;
}

/**
 * Patches renaming the anchor of the node at outline id `id`, last in the
 * text first. When the file declares the same name twice, the aliases of
 * the other one keep it. The original lines of the heliostats that are off,
 * in comments, follow (ADR 0010).
 */
export function renameAnchor(text: string, doc: Document, id: string, name: string): Patch[] {
  const node = locate(doc, id)?.node;
  if (!isNode(node) || isAlias(node) || !node.anchor)
    throw new Error('Not renamed: no anchor here');
  const old = node.anchor;
  if (name === old) return [];
  const error = anchorError(doc, name);
  if (error) throw new Error(error);
  const token = ownAnchor(text, node, 0);
  if (!token) throw new Error(`Not renamed: &${old} was not found in the text`);
  const patches: Patch[] = [{ start: token[0], end: token[1], insert: `&${name}` }];
  visit(doc, {
    Alias(_, alias) {
      if (alias.source !== old || deref(doc, alias).node !== node) return;
      const start = nodeRange(alias)?.[0];
      const end = (start ?? 0) + old.length + 1;
      if (start === undefined || text.slice(start, end) !== `*${old}`) {
        throw new Error(`Not renamed: an alias *${old} was not found in the text`);
      }
      patches.push({ start, end, insert: `*${name}` });
    },
  });
  for (const m of mentionsOf(text, [node]).get(node) ?? []) {
    patches.push({ start: m.start, end: m.end, insert: (m.declares ? '&' : '*') + name });
  }
  return patches.sort((a, b) => b.start - a.start);
}
