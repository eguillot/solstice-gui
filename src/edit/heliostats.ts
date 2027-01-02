import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  visit,
  type Alias,
  type Document,
  type Node,
  type Pair,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { pivotMatrix } from '../geometry/pivot';
import { anglesXYZ, IDENTITY, multiply, type Mat34, type Vec3 } from '../geometry/transform';
import { buildSceneModel, type SceneEntity, type SceneModel } from '../model/scene';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import { loadYaml } from '../yaml/load';
import { anchorsIn, checkBindings } from './alias';
import { anchorNames, nextName } from './entities';
import { eolOf, itemSpan } from './lists';
import type { Patch } from './patch';
import {
  blockText,
  numberText,
  readBlocks,
  stateLabel,
  vectorText,
  withoutBlocks,
  type OffState,
  type StateBlock,
  type Toward,
} from './stateBlocks';
import { pairSpan, removePair } from './structure';

/**
 * Heliostats on, in standby or disabled (ADR 0010, spec:
 * solstice-format.md#pivots): what the heliostats of a file are, their state,
 * and the text patches that change it.
 *
 * All of it is worked out on the file with every state block undone, the one
 * the user wrote: a heliostat is found there by its `zx_pivot`, which a
 * disabled one no longer has, and its lines are written again from there.
 */

/** One use of an entity with a `zx_pivot`. */
export interface Heliostat {
  /**
   * Outline id, in the file as it is, of the outermost entity that holds this
   * pivot, no other one, and not the anchor it aims at.
   */
  id: string;
  /** Names from the top-level entity to this one, joined by dots. */
  name: string;
  /** `null`: on. */
  state: OffState | null;
  /** What it aims at when on; absent when its pivot has an error. */
  aims?: 'point' | 'direction';
}

/** A file as it was read. */
interface Loaded {
  doc: Document;
  model: SceneModel;
}

/** A top-level item: the unit of text that aliases lead to. */
interface Region {
  index: number;
  item: YAMLMap;
  /** Anchored value of a template; absent for an entity. */
  template?: Node;
}

interface Found {
  name: string;
  /** Outline id with every block undone. */
  id: string;
  /** Aliases from the top-level entity to the pivot, each in its region. */
  hops: { alias: Alias; region: Region }[];
  /** Region that holds the pivot. */
  region: Region;
  entity: YAMLMap;
  scene: SceneEntity;
  /** World transform of the entity's parent. */
  parent: Mat34;
  /** Carried by another pivot: its orientation depends on the sun. */
  carried: boolean;
  /** Why its text cannot be changed. */
  blocked?: string;
  /** The block that holds its state, if it is off. */
  block?: StateBlock;
  /**
   * The step to the pivot that the block changes: an alias of `hops`, or the pivot itself
   * (`hops.length`). Not always the one `own` gives today: other uses of a template can have
   * come, or gone, since.
   */
  blockHop?: number;
  /** Every heliostat off in that block, this one included: its template got other uses. */
  sharers?: Found[];
}

/** The copy of a template, in a block of its own. */
interface Copy {
  name: string;
  /** Top-level item it was copied from. */
  index: number;
  block: StateBlock;
}

/** The lines of a new copy, under the anchor `name`. */
interface Copied {
  name: string;
  index: number;
  text: string;
  state: OffState;
}

/** A new block, in place of `length` characters of the file with every block undone. */
interface Added {
  at: number;
  length: number;
  text: string;
}

/** A heliostat left as it is, with the reason to show. */
export interface Refused {
  id: string;
  name: string;
  reason: string;
  /** Lines of the file that are not those the state wrote: `drop` gives them up. */
  edited?: string;
}

const pairOf = (map: YAMLMap, key: string): Pair | undefined =>
  map.items.find((p): p is Pair => isPair(p) && isScalar(p.key) && p.key.value === key);

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;

function lineEnd(text: string, at: number): number {
  const nl = text.indexOf('\n', at);
  return nl < 0 ? text.length : nl + 1;
}

const rangeOf = (node: unknown): [number, number] => {
  const r = nodeRange(node);
  if (!r) throw new Error('a node without a source range');
  return [r[0], r[1]];
};

/**
 * The file with every state block undone, its heliostats, and their blocks.
 * Throws when that file does not read.
 */
export class Field {
  readonly blocks: StateBlock[];
  readonly text: string;
  readonly doc: Document;
  readonly found: Found[] = [];
  /** The heliostats, in the order of the file. */
  readonly list: Heliostat[] = [];
  readonly copies: Copy[] = [];
  /** Number of aliases to each anchored node. */
  private readonly uses: Map<unknown, number> = new Map();
  private readonly templates: Map<unknown, Region> = new Map();
  /** Heliostats whose pivot is reached through each top-level item. */
  private readonly through: Map<number, number> = new Map();
  private readonly items: YAMLSeq | undefined;

  /**
   * `loaded` is the file already read, which is enough when no heliostat is
   * off. Else the original has to be read too, unless it is still that of
   * `previous`: a state that changes leaves it as it was.
   */
  constructor(source: string, loaded?: Loaded, previous?: Field) {
    this.blocks = readBlocks(source);
    this.text = withoutBlocks(source, this.blocks);
    if (previous?.text === this.text) {
      this.doc = previous.doc;
      this.items = previous.items;
      this.uses = previous.uses;
      this.templates = previous.templates;
      this.through = previous.through;
      this.found = previous.found.map(
        ({ block: _block, blockHop: _hop, sharers: _sharers, ...f }) => f,
      );
      this.readBlockUsers();
      return;
    }
    const ready = this.blocks.length === 0 ? loaded : undefined;
    if (ready) this.doc = ready.doc;
    else {
      const parsed = loadYaml(this.text);
      const error = parsed.diagnostics.find((d) => d.severity === 'error');
      if (error) {
        throw new Error(`The file does not read with every heliostat on: ${error.message}`);
      }
      this.doc = parsed.doc;
    }
    const list = this.doc.contents;
    if (!isSeq(list)) return;
    this.items = list;
    visit(this.doc, {
      Alias: (_, alias) => {
        const target = deref(this.doc, alias).node;
        this.uses.set(target, (this.uses.get(target) ?? 0) + 1);
      },
    });
    list.items.forEach((item, index) => {
      const value = isMap(item) ? getValue(item, 'template') : undefined;
      if (isMap(item) && isMap(value) && value.anchor) {
        this.templates.set(value, { index, item, template: value });
      }
    });
    this.find(ready?.model ?? buildSceneModel(this.doc, { entitiesOnly: true }));
    for (const f of this.found) {
      for (const i of new Set([...f.hops.map((h) => h.region.index), f.region.index])) {
        this.through.set(i, (this.through.get(i) ?? 0) + 1);
      }
    }
    this.readBlockUsers();
  }

  private readBlockUsers(): void {
    this.readCopies();
    this.readStates();
    for (const f of this.found) {
      const target = f.scene.pivotSpec?.target.type;
      this.list.push({
        id: this.currentId(f.id),
        name: f.name,
        state: f.block?.state ?? null,
        ...(target ? { aims: target === 'direction' ? 'direction' : 'point' } : {}),
      });
    }
  }

  private find(model: SceneModel): void {
    const pivots = new Map<SceneEntity, number>();
    const count = (e: SceneEntity): number => {
      const n = e.children.reduce((sum, c) => sum + count(c), e.pivot ? 1 : 0);
      pivots.set(e, n);
      return n;
    };
    model.roots.forEach(count);
    const walk = (e: SceneEntity, parent: Mat34, above: SceneEntity[]) => {
      const path = [...above, e];
      if (e.pivot === 'zx_pivot') {
        const target = e.pivotSpec?.target;
        const aim = target?.type === 'anchor' ? target.anchorId : undefined;
        const top = path.findIndex((a) => pivots.get(a) === 1 && !aim?.startsWith(`${a.id}/`));
        const last = top < 0 ? path.length - 1 : top;
        const names = path.slice(0, last + 1).map((a) => a.name);
        const f = this.trace(e, (path[last] ?? e).id, names.join('.'));
        if (f) {
          this.found.push({ ...f, parent, carried: above.some((a) => a.pivot !== undefined) });
        }
      }
      if (!pivots.get(e)) return;
      const world = multiply(parent, e.transform);
      e.children.forEach((c) => walk(c, world, path));
    };
    model.roots.forEach((r) => walk(r, IDENTITY, []));
  }

  /** The way from the top-level entity to a pivot, in the source. */
  private trace(
    scene: SceneEntity,
    id: string,
    name: string,
  ): Omit<Found, 'parent' | 'carried'> | undefined {
    const [top, ...keys] = scene.id.split('/');
    const index = Number(top);
    const item = this.items?.items[index];
    if (!isMap(item)) return undefined;
    let region: Region = { index, item };
    const hops: Found['hops'] = [];
    let blocked: string | undefined;
    const enter = (raw: unknown): unknown => {
      const { node, alias } = deref(this.doc, raw);
      const template = this.templates.get(node);
      if (isAlias(raw)) {
        hops.push({ alias: raw, region });
        if (template) region = template;
        else blocked ??= `&${alias} is used in several places: make it a template first`;
      } else if (isMap(node) || isSeq(node)) {
        if (node.anchor && this.uses.has(node)) {
          blocked ??= `&${node.anchor} is used in several places: make it a template first`;
        }
      }
      return node;
    };
    let node: unknown = item;
    for (const key of keys) {
      if (isSeq(node)) node = enter(node.items[Number(key)]);
      else if (isMap(node)) node = enter(getValue(node, key));
      else return undefined;
    }
    if (!isMap(node)) return undefined;
    return { id, name, hops, region, entity: node, scene, ...(blocked ? { blocked } : {}) };
  }

  private readCopies(): void {
    const starts = (this.items?.items ?? []).map((i) => nodeRange(i)?.[0] ?? 0);
    for (const block of this.blocks) {
      const name = /^ *- +template *: *&([^\s,[\]{}]+)/.exec(block.lines)?.[1];
      if (block.original !== '' || name === undefined) continue;
      const after = starts.findIndex((s) => s >= block.at);
      this.copies.push({ name, block, index: (after < 0 ? starts.length : after) - 1 });
    }
  }

  private readStates(): void {
    const changed = this.blocks.filter((b) => b.original !== '');
    if (changed.length === 0) return;
    const users = new Map<StateBlock, Found[]>();
    for (const f of this.found) {
      const pivot = pairOf(f.entity, 'zx_pivot');
      const places = f.hops.map((h) => rangeOf(h.alias));
      if (pivot) places.push(pairSpan(this.text, pivot)); // the block can be on its `target` only
      for (const [hop, [from, to]] of places.entries()) {
        const block = changed.find((b) => from < b.at + b.original.length && to > b.at);
        if (!block) continue;
        f.block = block;
        f.blockHop = hop;
        f.sharers = users.get(block) ?? [];
        f.sharers.push(f);
        users.set(block, f.sharers);
        break;
      }
    }
  }

  /**
   * The reverse of `currentId`; undefined in the copy of a template, which the
   * original does not have.
   */
  originalId(id: string): string | undefined {
    const index = Number.parseInt(id, 10);
    let before = 0;
    for (const c of this.copies) {
      const at = c.index + 1 + before; // where this copy is in the file
      if (at === index) return undefined;
      if (at > index) break;
      before++;
    }
    return id.replace(/^\d+/, String(index - before));
  }

  /**
   * Offset in the file of `at`, in the original: before the block that starts there. The
   * copies of a template are written at its end: `at` is before them, or after with `past`.
   */
  currentOffset(at: number, past = false): number {
    return this.blocks.reduce(
      (to, b) =>
        b.at < at || (past && b.at === at && b.original === '')
          ? to + b.text.length - b.original.length
          : to,
      at,
    );
  }

  /** Outline id in the file as it is, where the copies are items too. */
  currentId(id: string): string {
    const index = Number.parseInt(id, 10);
    const before = this.copies.filter((c) => c.index < index).length;
    return id.replace(/^\d+/, String(index + before));
  }

  private isShared(r: Region): boolean {
    if (!r.template) return false;
    return (this.uses.get(r.template) ?? 0) > 1 || (this.through.get(r.index) ?? 0) > 1;
  }

  /** The region whose lines change: the first one, from the pivot up, that is this heliostat's only. */
  private own(f: Found): { region: Region; hop: number } {
    let { region } = f;
    let hop = f.hops.length;
    while (hop > 0 && this.isShared(region)) {
      hop--;
      region = f.hops[hop]?.region ?? region;
    }
    return { region, hop };
  }

  /** Whole lines that hold every change a state can make to `f`. */
  private widest(f: Found): [number, number] {
    const { region, hop } = this.own(f);
    const alias = f.hops[hop]?.alias;
    if (alias) return this.lines(region, ...rangeOf(alias));
    const spans = ['transform', 'zx_pivot']
      .map((k) => pairOf(f.entity, k))
      .flatMap((p) => (p ? [pairSpan(this.text, p)] : []));
    return this.lines(
      region,
      Math.min(...spans.map((s) => s[0])),
      Math.max(...spans.map((s) => s[1])),
    );
  }

  /** Heliostats without lines of their own, with one they share them with. */
  sharedLines(): Map<Found, Found> {
    const spans = this.found.flatMap((f) => {
      if (f.blocked) return [];
      try {
        return [{ f, span: this.widest(f) }];
      } catch {
        return []; // `render` says why
      }
    });
    spans.sort((a, b) => a.span[0] - b.span[0]);
    const out = new Map<Found, Found>();
    let last: (typeof spans)[number] | undefined;
    for (const s of spans) {
      if (last && s.span[0] < last.span[1]) {
        out.set(s.f, last.f);
        if (!out.has(last.f)) out.set(last.f, s.f);
      }
      if (!last || s.span[1] > last.span[1]) last = s;
    }
    return out;
  }

  /** The lines of the smallest key or list item in block style that holds `[from, to)`. */
  private lines(region: Region, start: number, end: number): [number, number] {
    const { text } = this;
    let [from, to] = [start, end];
    while (from < to && text[from] === ' ') from++; // not past a line break: `target:⏎` is in it
    while (to > from && /\s/.test(text[to - 1] ?? '')) to--;
    if (!this.items) throw new Error('the file is not a list of items');
    if (this.items.flow) throw new Error('the file is written on one line, in flow style');
    let best = itemSpan(text, this.items, region.index);
    let node: unknown = region.item;
    for (;;) {
      if (isMap(node) && !node.flow) {
        const held = node.items.filter((p) => {
          const [a, b] = pairSpan(text, p);
          return a < to && b > from;
        });
        const first = held[0];
        const last = held[held.length - 1];
        if (!first || !last) return best;
        const key = pairSpan(text, first)[0];
        const stop = pairSpan(text, last)[1];
        if (key > from || stop < to) return best; // the change starts above, or goes on below
        const line = lineStart(text, key);
        if (text.slice(line, key).trim() === '') best = [line, lineEnd(text, stop)];
        if (first !== last) return best;
        node = first.value;
      } else if (isSeq(node) && !node.flow) {
        const list: YAMLSeq = node;
        const index = list.items.findIndex((i) => {
          const r = nodeRange(i);
          return r !== undefined && r[0] <= from && r[1] >= to;
        });
        if (index < 0) return best;
        try {
          best = itemSpan(text, list, index);
        } catch {
          // `- - item`: it does not start its own line, the outer one does.
        }
        node = list.items[index];
      } else return best;
    }
  }

  /** What `state` changes in the text of the pivot's entity. */
  private changes(f: Found, state: OffState): { patches: Patch[]; gone: unknown[] } {
    const { text } = this;
    const pivot = pairOf(f.entity, 'zx_pivot');
    const spec = f.scene.pivotSpec;
    if (!pivot || !spec) {
      throw new Error('its pivot has an error: see the diagnostics, its target may be missing');
    }
    const write = (pair: Pair, value: string): Patch => ({
      start: text.indexOf(':', rangeOf(pair.key)[1]) + 1,
      end: pairSpan(text, pair)[1],
      insert: ` ${value}`,
    });
    if (state.state === 'standby') {
      const aim =
        'position' in state
          ? `{position: ${vectorText(state.position)}}`
          : `{direction: ${vectorText(turned(spec.target, state.angle, state.toward))}}`;
      const value = deref(this.doc, pivot.value).node;
      const target = isMap(value) ? pairOf(value, 'target') : undefined;
      if (!isMap(value) || !target) throw new Error('its pivot has an error');
      if (!isAlias(pivot.value)) return { patches: [write(target, aim)], gone: [value] };
      const parts = value.items.map((p) => {
        const key = scalarText(p.key) ?? '';
        return `${key}: ${p === target ? aim : this.flow(p.value)}`;
      });
      return { patches: [write(pivot, `{${parts.join(', ')}}`)], gone: [] };
    }
    if (f.carried) throw new Error('another pivot carries it: its rest position would move');
    const world = multiply(f.parent, f.scene.transform);
    const rest = multiply(
      f.scene.transform,
      pivotMatrix(restAngles(world, state.normal), spec.spacing),
    );
    const own = pairOf(f.entity, 'transform');
    const value = transformText(rest);
    if (!own) {
      const [start, end] = pairSpan(text, pivot);
      return {
        patches: [{ start, end, insert: `transform: ${value}` }],
        gone: [pivot.value],
      };
    }
    return {
      patches: [write(own, value), removePair(text, f.entity, pivot)],
      gone: [pivot.value, own.value],
    };
  }

  /** A number or a list of numbers, as written, in flow style. */
  private flow(raw: unknown): string {
    const { node } = deref(this.doc, raw);
    if (isSeq(node)) return `[${node.items.map((i) => this.flow(i)).join(', ')}]`;
    return scalarText(node) ?? '';
  }

  /** Refuse to lose an anchor that other lines use. */
  private checkGone(gone: readonly unknown[]): void {
    for (const root of gone) {
      const inside = new Map<unknown, number>();
      const declared: Node[] = [];
      if (!isMap(root) && !isSeq(root) && !isScalar(root)) continue;
      visit(root, {
        Node: (_, n) => {
          if (isAlias(n)) {
            const target = deref(this.doc, n).node;
            inside.set(target, (inside.get(target) ?? 0) + 1);
          } else if (n.anchor && this.uses.has(n)) declared.push(n);
        },
      });
      for (const n of declared) {
        if (isAlias(n) || (this.uses.get(n) ?? 0) <= (inside.get(n) ?? 0)) continue;
        throw new Error(
          `other lines use &${n.anchor}, which is written in it: move it to a template`,
        );
      }
    }
  }

  /** Lines of a template with `patches`, under the anchor `name`, its other anchors left out. */
  private copyLines(r: Region, name: string, patches: readonly Patch[]): string {
    if (!this.items) throw new Error('the file is not a list of items');
    const [start, end] = itemSpan(this.text, this.items, r.index);
    checkBindings(this.doc, r.item, end);
    const edits = [...patches];
    for (const a of anchorsIn(this.text, r.item, start)) {
      if (patches.some((p) => p.start <= a.token[0] && a.token[1] <= p.end)) continue;
      edits.push(
        a.node === r.template
          ? { start: a.token[0], end: a.token[1], insert: `&${name}` }
          : { start: a.cut[0], end: a.cut[1], insert: '' },
      );
    }
    return patched(this.text.slice(start, end), start, edits);
  }

  /**
   * The block that puts `f` in `state`, and where. The templates on the way
   * that other heliostats use are copied: `copy` gives the name of the copy
   * whose lines are `lines(name)`. `at`: the step to change (`blockHop`), else the one of `own`.
   */
  render(
    f: Found,
    state: OffState,
    copy: (r: Region, lines: (name: string) => string) => string,
    at?: number,
  ): { span: [number, number]; text: string } {
    if (f.blocked) throw new Error(f.blocked);
    const { region, hop } =
      at === undefined ? this.own(f) : { region: f.hops[at]?.region ?? f.region, hop: at };
    const change = this.changes(f, state);
    let { patches } = change;
    if (hop === f.hops.length) this.checkGone(change.gone);
    let holder = f.region;
    for (let i = f.hops.length - 1; i >= hop; i--) {
      const step = f.hops[i];
      if (!step) break;
      const inner = patches;
      const from = holder;
      const name = copy(from, (n) => this.copyLines(from, n, inner));
      const [start, end] = rangeOf(step.alias);
      patches = [{ start, end, insert: `*${name}` }];
      holder = step.region;
    }
    const span = this.lines(
      region,
      Math.min(...patches.map((p) => p.start)),
      Math.max(...patches.map((p) => p.end)),
    );
    const original = this.text.slice(...span);
    const lines = patched(original, span[0], patches);
    return { span, text: blockText(state, original, lines, eolOf(this.text)) };
  }

  /** Where a copy of the template goes: after it. */
  copyPlace(index: number): number {
    if (!this.items) throw new Error('the file is not a list of items');
    return itemSpan(this.text, this.items, index)[1];
  }
}

/**
 * The heliostats of a file that was read, or why they cannot be: the file reads
 * as it is, but not with every heliostat on.
 */
export function readField(
  text: string,
  loaded: Loaded,
  previous?: Field,
): { field?: Field; fieldError?: string } {
  try {
    return { field: new Field(text, loaded, previous) };
  } catch (e) {
    return { fieldError: e instanceof Error ? e.message : String(e) };
  }
}

/** `text`, which starts at `offset`, with `patches` applied. */
function patched(text: string, offset: number, patches: readonly Patch[]): string {
  let out = text;
  for (const p of [...patches].sort((a, b) => b.start - a.start || b.end - a.end)) {
    out = out.slice(0, p.start - offset) + p.insert + out.slice(p.end - offset);
  }
  return out;
}

const DEG = Math.PI / 180;

/** A `direction` target turned by `angle`: in its vertical plane, or around the vertical. */
function turned(
  target: NonNullable<SceneEntity['pivotSpec']>['target'],
  angle: number,
  toward: Toward,
): Vec3 {
  if (target.type !== 'direction') {
    throw new Error('it aims at a point, not in a direction: give a standby point instead');
  }
  const [x, y, z] = target.direction;
  const flat = Math.hypot(x, y);
  if (flat < 1e-9 * Math.abs(z)) {
    throw new Error('it aims along the vertical, which has no side to turn to');
  }
  const side = toward === 'left' ? angle : toward === 'right' ? -angle : 0;
  const rise = toward === 'up' ? angle : toward === 'down' ? -angle : 0;
  const azimuth = Math.atan2(y, x) + side * DEG;
  const elevation = Math.atan2(z, flat) + rise * DEG;
  const c = Math.cos(elevation);
  return [c * Math.cos(azimuth), c * Math.sin(azimuth), Math.sin(elevation)];
}

/** Pivot angles that turn local +Y, the normal Solstice aims, to `normal` in the world. */
function restAngles(world: Mat34, normal: Vec3): { angleX: number; angleZ: number } {
  const local = [0, 3, 6].map(
    (c) =>
      (world[c] ?? 0) * normal[0] +
      (world[c + 1] ?? 0) * normal[1] +
      (world[c + 2] ?? 0) * normal[2],
  );
  const size = Math.hypot(...local);
  // Rounding noise would otherwise turn a mirror that lies flat about the vertical.
  const [x = 0, y = 0, z = 0] = local.map((v) => Math.round((v / size) * 1e9) / 1e9 + 0);
  const flat = Math.hypot(x, y);
  return {
    angleX: Math.atan2(z, flat),
    angleZ: flat === 0 ? 0 : x === 0 ? (y > 0 ? 0 : Math.PI) : Math.atan2(-x, y),
  };
}

/** A `transform` value, without the parts that do nothing. */
function transformText(m: Mat34): string {
  const translation = vectorText([m[9], m[10], m[11]]);
  const rotation = vectorText(anglesXYZ(m));
  const none = '[0, 0, 0]';
  const parts = [
    ...(translation === none ? [] : [`translation: ${translation}`]),
    ...(rotation === none && translation !== none ? [] : [`rotation: ${rotation}`]),
  ];
  return `{${parts.join(', ')}}`;
}

/** The values as they will be written, so that reading them back changes nothing. */
function checked(state: OffState): OffState {
  const round = (v: Vec3): Vec3 => [
    Number(numberText(v[0])),
    Number(numberText(v[1])),
    Number(numberText(v[2])),
  ];
  const finite = (v: readonly number[]) => v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e15);
  if (state.state === 'disabled') {
    const size = Math.hypot(...state.normal);
    if (!finite(state.normal) || !(size > 0)) throw new Error('The rest direction is not one');
    const [x, y, z] = state.normal;
    return { state: 'disabled', normal: round([x / size, y / size, z / size]) };
  }
  if ('position' in state) {
    if (!finite(state.position)) throw new Error('The standby point is not a point');
    return { state: 'standby', position: round(state.position) };
  }
  const angle = Number(numberText(state.angle));
  if (!(angle > 0 && angle <= 180))
    throw new Error('The standby angle must be in ]0, 180] degrees');
  return { state: 'standby', angle, toward: state.toward };
}

/**
 * Patches (in order, each on the text the previous one gives) that put the
 * heliostats `ids` in `state`, or turn them on again with `null`. The others
 * keep their lines. A heliostat that cannot change is in `refused`.
 *
 * `drop`: go on when the lines of a heliostat that is off were edited, which
 * loses the edit.
 */
export function setHeliostats(
  field: Field,
  ids: readonly string[],
  state: OffState | null,
  options: { drop?: boolean } = {},
): { patches: Patch[]; refused: Refused[] } {
  const wanted = state && checked(state);
  const label = wanted && stateLabel(wanted);
  const asked = new Set(ids);
  const targets = field.found.filter((f) => asked.has(field.currentId(f.id)));
  const known = new Set(targets.map((f) => field.currentId(f.id)));
  const missing = ids.find((id) => !known.has(id));
  if (missing !== undefined) throw new Error(`${missing} is not a heliostat`);

  const shared = field.sharedLines();
  const refused: Refused[] = [];
  const gone = new Set<StateBlock>();
  const blocks: Added[] = [];
  const copies: Copied[] = [];
  const taken = new Set([...anchorNames(field.doc), ...field.copies.map((c) => c.name)]);

  /** Writes the block that puts `f` in `to`. */
  const turnOff = (f: Found, to: OffState, made: { blocks: Added[]; copies: Copied[] }) => {
    const as = stateLabel(to);
    const { span, text } = field.render(f, to, (r, lines) => {
      const same = [
        ...field.copies
          .filter((c) => c.index === r.index && stateLabel(c.block.state) === as)
          .map((c) => ({ name: c.name, lines: c.block.lines })),
        ...[...copies, ...made.copies]
          .filter((c) => c.index === r.index && stateLabel(c.state) === as)
          .map((c) => ({ name: c.name, lines: c.text })),
      ].find((c) => c.lines === lines(c.name));
      if (same) return same.name;
      const base = `${r.template?.anchor ?? 'template'}_${to.state}`;
      const name = taken.has(base) ? nextName(base, taken) : base;
      made.copies.push({ name, index: r.index, text: lines(name), state: to });
      taken.add(name);
      return name;
    });
    made.blocks.push({ at: span[0], length: span[1] - span[0], text });
  };

  const done = new Set<Found>();
  for (const target of targets) {
    if (done.has(target)) continue;
    // Those of one block change together: the ones not asked for get their state again, in
    // lines of their own.
    const unit = target.sharers ?? [target];
    const changing = unit.filter((f) => asked.has(field.currentId(f.id)));
    changing.forEach((f) => done.add(f));
    const block = target.block;
    if ((block ? stateLabel(block.state) : null) === label) continue;
    const made: { blocks: Added[]; copies: Copied[] } = { blocks: [], copies: [] };
    const refuse = (reason: string, edited?: string) => {
      for (const f of changing) {
        refused.push({
          id: field.currentId(f.id),
          name: f.name,
          reason,
          ...(edited === undefined ? {} : { edited }),
        });
      }
    };
    try {
      const next = unit.map((f) => ({
        f,
        to: asked.has(field.currentId(f.id)) ? wanted : (block?.state ?? null),
      }));
      for (const { f, to } of next) {
        if (!to) continue; // its lines are there already
        const other = shared.get(f);
        if (other) {
          throw new Error(
            `it is written in the same lines as ${other.name}: put them on separate lines first`,
          );
        }
        if (f.blocked) throw new Error(f.blocked);
      }
      if (block && !options.drop) {
        const lost = unit.map((f) => lostEdit(field, f, block));
        // Written for one of them, when the others were not there.
        if (lost[0] !== undefined && !lost.includes(undefined)) {
          refuse(lost[0], block.lines);
          continue;
        }
      }
      for (const { f, to } of next) if (to) turnOff(f, to, made);
      copies.push(...made.copies);
      blocks.push(...made.blocks);
      if (block) gone.add(block);
    } catch (e) {
      refuse(e instanceof Error ? e.message : String(e));
    }
  }
  dropUnused(field, gone, [...blocks.map((b) => b.text), ...copies.map((c) => c.text)]);
  return { patches: write(field, gone, blocks, copies), refused };
}

/**
 * Why turning `f` on, or to another state, could lose an edit: its block, or a copy it
 * uses, is not what its state writes today. Undefined when it is.
 */
function lostEdit(field: Field, f: Found, block: StateBlock): string | undefined {
  const changed =
    'its lines, or what they depend on, changed since it was turned off, and the change would be lost';
  let noCopy = false;
  try {
    const find = (r: Region, lines: (name: string) => string) => {
      const found = field.copies.find(
        (c) =>
          c.index === r.index &&
          stateLabel(c.block.state) === stateLabel(block.state) &&
          c.block.lines === lines(c.name),
      );
      noCopy ||= !found;
      return found?.name ?? '';
    };
    const { text } = field.render(f, block.state, find, f.blockHop);
    return noCopy || text !== block.text ? changed : undefined;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return noCopy
      ? changed
      : `the app cannot check that its lines are still those it wrote, and an edit in them would be lost (once on, ${why})`;
  }
}

export const aliasesIn = (text: string): string[] =>
  [...text.matchAll(/\*([^\s,[\]{}]+)/g)].map((m) => m[1] ?? '');

/** Add to `gone` the copies that only the blocks already in it used. */
export function dropUnused(field: Field, gone: Set<StateBlock>, added: readonly string[]): void {
  if (gone.size === 0) return;
  const users = (without: ReadonlySet<StateBlock>, more: readonly string[]) => {
    const used = new Set<string>();
    const follow = (text: string) => {
      for (const name of aliasesIn(text)) {
        if (used.has(name)) continue;
        used.add(name);
        field.copies.filter((c) => c.name === name).forEach((c) => follow(c.block.lines));
      }
    };
    follow(field.text);
    field.blocks.forEach((b) => b.original !== '' && !without.has(b) && follow(b.lines));
    more.forEach(follow);
    return used;
  };
  const before = users(new Set(), []);
  const after = users(gone, added);
  for (const c of field.copies) {
    if (before.has(c.name) && !after.has(c.name)) gone.add(c.block);
  }
}

/** Undo the blocks `gone`, then write the new ones, each pass from the end of the file. */
function write(
  field: Field,
  gone: ReadonlySet<StateBlock>,
  blocks: readonly Added[],
  copies: readonly Copied[],
): Patch[] {
  const patches: Patch[] = [...field.blocks]
    .reverse()
    .filter((b) => gone.has(b))
    .map((b) => ({ start: b.start, end: b.end, insert: b.original }));
  if (blocks.length === 0) return patches;
  const eol = eolOf(field.text);
  const kept = field.blocks.filter((b) => !gone.has(b));
  const added = [
    // A copy goes before a block that starts where it does.
    ...copies.map((c) => ({
      at: field.copyPlace(c.index),
      length: 0,
      text: blockText(c.state, '', c.text, eol),
    })),
    ...blocks,
  ].sort((a, b) => a.at - b.at || a.length - b.length);
  // Offsets in the text that still has the blocks kept.
  let before = 0;
  let shift = 0;
  const placed = added.map((a) => {
    for (let k = kept[before]; k; k = kept[before]) {
      if (k.at > a.at || (k.at === a.at && k.original !== '')) break;
      shift += k.text.length - k.original.length;
      before++;
    }
    return { start: a.at + shift, end: a.at + shift + a.length, insert: a.text };
  });
  return [...patches, ...placed.reverse()];
}
