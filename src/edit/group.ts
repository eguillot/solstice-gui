import { holderIn } from '../model/holder';
import type { OutlineNode } from '../model/outline';
import type { Field, Heliostat } from './heliostats';
import type { Patch } from './patch';
import { mapSelection } from './selection';

/** The heliostat that holds a node, or else those under it. */
export function heliostatsAt(list: readonly Heliostat[], id: string): string[] {
  const holder = holderIn(new Set(list.map((h) => h.id)), id);
  if (holder !== undefined) return [holder];
  return list.filter((h) => h.id.startsWith(`${id}/`)).map((h) => h.id);
}

interface Shown {
  outline: readonly OutlineNode[];
  field?: Field;
}

/**
 * The ids that heliostats have after an edit, without those it removed. A state
 * rewrites their lines, and a copied template shifts their ids: as long as the
 * file has the same heliostats, each keeps its rank; else they are followed by
 * their text (`mapSelection`).
 */
export function mapHeliostats(
  before: Shown,
  after: Shown,
  ids: readonly string[],
  patches: readonly Patch[],
): string[] {
  const from = before.field?.list ?? [];
  const to = after.field?.list ?? [];
  const wanted = new Set(ids);
  if (from.length === to.length && from.every((h, i) => h.name === to[i]?.name))
    return to.filter((_, i) => wanted.has(from[i]?.id ?? '')).map((h) => h.id);
  return ids.flatMap((id) => mapSelection(before.outline, after.outline, id, patches) ?? []);
}
