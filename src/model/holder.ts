/**
 * Which of `ids` is `id`, or holds it in the tree: outline ids are paths
 * (`3/entity/children/0`), so the innermost one of its path.
 */
export function holderIn(
  ids: { has: (id: string) => boolean; size: number },
  id: string,
): string | undefined {
  if (ids.size === 0) return undefined;
  for (let end = id.length; end > 0; end = id.lastIndexOf('/', end - 1)) {
    const path = id.slice(0, end);
    if (ids.has(path)) return path;
  }
  return undefined;
}
