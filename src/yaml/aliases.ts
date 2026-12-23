import { isAlias, visit, type Document } from 'yaml';

/** Per parsed document (documents are never mutated, see `loadYaml`). */
const usages = new WeakMap<Document, ReadonlyMap<string, number>>();

/** Number of `*name` usages per anchor name. */
export function aliasUsage(doc: Document): ReadonlyMap<string, number> {
  const known = usages.get(doc);
  if (known) return known;
  const usage = new Map<string, number>();
  visit(doc, {
    Alias(_, node) {
      if (isAlias(node)) usage.set(node.source, (usage.get(node.source) ?? 0) + 1);
    },
  });
  usages.set(doc, usage);
  return usage;
}
