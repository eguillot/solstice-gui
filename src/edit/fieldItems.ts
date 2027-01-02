import { duplicateEntity, removeEntity } from './entities';
import { aliasesIn, dropUnused, Field, setHeliostats } from './heliostats';
import { nodeRange } from '../yaml/nodes';
import { applyPatches, type Patch } from './patch';
import { stateLabel, type StateBlock } from './stateBlocks';

/**
 * Duplicating and deleting an entity or a template with the heliostats it holds
 * (ADR 0010). Worked out on the file with every one on, where the items are
 * whole: the blocks of those that are off are comments around and inside them.
 */

/** Outline id of an entity or template in the file with every heliostat on. */
function originalId(field: Field, id: string): string {
  const original = field.originalId(id);
  if (original === undefined) {
    throw new Error(
      'This template was written for heliostats that are off, and goes when they are turned on',
    );
  }
  return original;
}

const isItem = (id: string) => /^\d+\/[^/]+$/.test(id);

const endOf = (b: StateBlock) => b.at + b.original.length;

/** `removeEntity`, with the blocks of its heliostats and the templates copied only for them. */
export function removeFromField(field: Field, id: string): Patch[] {
  const original = originalId(field, id);
  const patches = removeEntity(field.text, field.doc, original);
  const gone = new Set<StateBlock>();
  for (const { start, end } of patches) {
    for (const b of field.blocks) {
      if (b.original === '' || endOf(b) <= start || b.at >= end) continue;
      if (b.at < start || endOf(b) > end) {
        throw new Error(
          'Not deleted: its lines also hold a heliostat that is off. Turn that one on first',
        );
      }
      gone.add(b);
    }
  }
  const inside = new Set(gone);
  // A heliostat can lose its pivot, in a template it uses: nothing would then turn it on, so
  // its original lines come back.
  const cut = (node: unknown) => {
    const from = nodeRange(node)?.[0] ?? -1;
    return patches.some((p) => p.start <= from && from < p.end);
  };
  const lost = new Set(
    field.found.flatMap((f) =>
      f.block && (cut(f.entity) || f.hops.some((h) => cut(h.alias))) ? [f.block] : [],
    ),
  );
  for (const f of field.found) {
    const stays = !cut(f.entity) && !f.hops.some((h) => cut(h.alias));
    if (f.block && stays) lost.delete(f.block); // another one is off in it
  }
  lost.forEach((b) => gone.add(b));
  dropUnused(field, gone, []);
  // The copies of a template that goes, unless a line written by hand uses them.
  for (const c of isItem(original) ? field.copies : []) {
    const used = field.blocks.some((b) => !gone.has(b) && aliasesIn(b.lines).includes(c.name));
    if (c.index === Number.parseInt(original, 10) && !used) gone.add(c.block);
  }
  const spans: Patch[] = patches.map(({ start, end, insert }) => ({
    start: field.currentOffset(start, true), // the copies there are the previous item's
    end: field.currentOffset(end),
    insert,
  }));
  for (const b of gone) {
    if (inside.has(b) || spans.some((s) => s.start <= b.start && b.end <= s.end)) continue;
    spans.push({ start: b.start, end: b.end, insert: b.original });
  }
  return spans.sort((a, b) => b.start - a.start);
}

/**
 * `duplicateEntity`, its heliostats in the same states. `text` is the file.
 * The id is the copy's in the file with every heliostat on.
 */
export function duplicateInField(
  field: Field,
  text: string,
  id: string,
): { patches: Patch[]; originalId: string } {
  const source = originalId(field, id);
  const copy = duplicateEntity(field.text, field.doc, source);
  const patches = copy.patches.map(({ start, insert }) => {
    const at = field.currentOffset(start, isItem(source)); // a child stays in its template
    return { start: at, end: at, insert };
  });
  const within = (f: { id: string }, of: string) => f.id === of || f.id.startsWith(`${of}/`);
  const states = field.found.filter((f) => within(f, source)).map((f) => f.block?.state);
  let now = applyPatches(text, patches);
  let last: Field | undefined;
  const labels = states.map((s) => (s ? stateLabel(s) : ''));
  for (const [i, state] of states.entries()) {
    if (!state || labels.indexOf(labels[i] ?? '') !== i) continue; // all of a state at once
    const next = new Field(now, undefined, last);
    last = next;
    const ids = next.found
      .filter((f) => within(f, copy.id))
      .filter((_, k) => labels[k] === labels[i])
      .map((f) => next.currentId(f.id));
    const off = setHeliostats(next, ids, state);
    const [refused] = off.refused;
    if (refused) throw new Error(`Not duplicated: ${refused.name}, ${refused.reason}`);
    patches.push(...off.patches);
    now = applyPatches(now, off.patches);
  }
  return { patches, originalId: copy.id };
}
