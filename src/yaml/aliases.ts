import { isAlias, visit, type Document } from 'yaml';

/** Number of `*name` usages per anchor name. */
export function aliasUsage(doc: Document): Map<string, number> {
  const usage = new Map<string, number>();
  visit(doc, {
    Alias(_, node) {
      if (isAlias(node)) usage.set(node.source, (usage.get(node.source) ?? 0) + 1);
    },
  });
  return usage;
}
