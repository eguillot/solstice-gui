import { isMap, isPair, isScalar, isSeq, type Document } from 'yaml';
import { aliasUsage } from '../yaml/aliases';
import {
  anchorOf,
  brief,
  deref,
  getText,
  getValue,
  keysOf,
  nodeRange,
  spanRange,
} from '../yaml/nodes';
import { integerOf } from '../yaml/numbers';
import type { Range } from '../yaml/types';

/**
 * Outline of a Solstice scene, derived from the YAML Document (never edited
 * directly). Spec: docs/solstice-format.md.
 */

export type OutlineKind =
  | 'sun'
  | 'atmosphere'
  | 'entity'
  | 'template'
  | 'geometry'
  | 'object'
  | 'material'
  | 'medium'
  | 'spectrum'
  | 'pivot'
  | 'anchor'
  | 'unknown';

export interface OutlineNode {
  /** Stable id = usage path in the document, e.g. `3/entity/children/0`. */
  id: string;
  kind: OutlineKind;
  /**
   * The node's `name` if it has one, else its anchor, else its kind. A
   * template goes by its anchor, which is how the file refers to it.
   */
  label: string;
  /** Secondary text (kind, shape, material type, target…). */
  detail?: string;
  /** Source span of the node itself (the anchored node when reached via an alias). */
  range?: Range;
  /** Set when this node is reached through `*alias`. */
  viaAlias?: string;
  /** With `viaAlias`: id of the anchored node where it is defined, if the outline shows it. */
  definition?: string;
  /** An object's material given as `*alias`, and the id of its definition as above. */
  material?: { alias: string; definition?: string };
  /** Anchor (`&name`) declared on this node, with its number of alias usages. */
  anchor?: { name: string; usages: number };
  children: OutlineNode[];
}

/** spec: solstice-format.md#shapes */
export const SHAPE_KEYS = [
  'cuboid',
  'cylinder',
  'sphere',
  'stl',
  'plane',
  'hemisphere',
  'parabol',
  'parabolic-cylinder',
  'hyperbol',
] as const;

/** spec: solstice-format.md#material */
export const MATERIAL_KEYS = [
  'mirror',
  'matte',
  'dielectric',
  'thin_dielectric',
  'virtual',
] as const;

const TOP_LEVEL_KINDS: Record<string, OutlineKind> = {
  sun: 'sun',
  atmosphere: 'atmosphere',
  entity: 'entity',
  template: 'template',
  geometry: 'geometry',
  material: 'material',
  medium: 'medium',
  spectrum: 'spectrum',
};

class Builder {
  private readonly usage: ReadonlyMap<string, number>;
  /** Anchored nodes currently on the recursion stack (cycle guard). */
  private readonly stack = new Set<unknown>();
  /** YAML node of each outline node (aliases resolved), and of the material of each object. */
  private readonly sources = new Map<OutlineNode, unknown>();
  private readonly materials = new Map<OutlineNode, unknown>();

  constructor(private readonly doc: Document) {
    this.usage = aliasUsage(doc);
  }

  build(): OutlineNode[] {
    const root = this.doc.contents;
    if (!isSeq(root)) return [];
    const outline = root.items.map((item, i) => this.topLevel(item, String(i)));
    this.linkDefinitions(outline);
    return outline;
  }

  /** Point the nodes reached through an alias to the place that defines them. */
  private linkDefinitions(outline: readonly OutlineNode[]): void {
    const ids = new Map<unknown, string>();
    const collect = (n: OutlineNode): void => {
      if (n.viaAlias) return;
      const source = this.sources.get(n);
      if (source !== undefined) ids.set(source, n.id);
      n.children.forEach(collect);
    };
    outline.forEach(collect);
    const link = (n: OutlineNode): void => {
      const definition = n.viaAlias && ids.get(this.sources.get(n));
      if (definition) n.definition = definition;
      const material = n.material && ids.get(this.materials.get(n));
      if (n.material && material) n.material.definition = material;
      n.children.forEach(link);
    };
    outline.forEach(link);
  }

  /** Label a node without a `name` by its anchor; what it is goes to the detail. */
  private byAnchor(node: OutlineNode): OutlineNode {
    if (!node.anchor) return node;
    node.detail = [node.label, node.detail].filter(Boolean).join(', ');
    node.label = node.anchor.name;
    return node;
  }

  private base(
    id: string,
    kind: OutlineKind,
    label: string,
    raw: unknown,
    extra?: Partial<OutlineNode>,
  ): OutlineNode {
    const { node, alias } = deref(this.doc, raw);
    const out: OutlineNode = { id, kind, label, children: [], ...extra };
    const range = nodeRange(node);
    if (range) out.range = range;
    if (alias) out.viaAlias = alias;
    const anchor = anchorOf(node);
    if (anchor) out.anchor = { name: anchor, usages: this.usage.get(anchor) ?? 0 };
    this.sources.set(out, node);
    return out;
  }

  private topLevel(item: unknown, id: string): OutlineNode {
    if (!isMap(item) || item.items.length !== 1) {
      return this.base(id, 'unknown', 'Unknown item', item, {
        detail: 'expected a single-key mapping',
      });
    }
    const pair = item.items[0];
    if (!isPair(pair) || !isScalar(pair.key)) return this.base(id, 'unknown', 'Unknown item', item);
    const key = String(pair.key.value);
    const kind = TOP_LEVEL_KINDS[key] ?? 'unknown';
    const childId = `${id}/${key}`;
    let node: OutlineNode;
    switch (kind) {
      case 'entity':
      case 'template':
        node = this.entity(pair.value, childId, kind);
        break;
      case 'geometry':
        node = this.geometry(pair.value, childId);
        break;
      case 'material':
        node = this.byAnchor(
          this.base(childId, 'material', 'material', pair.value, {
            detail: this.materialSummary(pair.value),
          }),
        );
        break;
      case 'medium':
      case 'spectrum':
        node = this.byAnchor(this.base(childId, kind, key, pair.value));
        break;
      case 'sun':
        node = this.base(childId, 'sun', 'sun', pair.value, {
          detail: this.sunSummary(pair.value),
        });
        break;
      default:
        node = this.base(childId, kind, key, pair.value);
    }
    // Include the key in the span so the properties panel shows `entity:` etc.
    const span = spanRange(nodeRange(pair.key), node.range);
    if (span && !node.viaAlias) node.range = span;
    return node;
  }

  private entity(raw: unknown, id: string, kind: 'entity' | 'template'): OutlineNode {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return this.base(id, 'unknown', kind, raw, { detail: 'expected a mapping' });
    if (this.stack.has(node)) {
      return this.base(id, 'unknown', '(cycle)', raw, { detail: 'recursive alias' });
    }
    this.stack.add(node);
    try {
      const name = getText(this.doc, node, 'name');
      const out = this.base(id, kind, name === undefined ? '(unnamed)' : String(name), raw);
      const details: string[] = [];
      if (integerOf(deref(this.doc, getValue(node, 'primary')).node) === 1) details.push('primary');

      const geometry = getValue(node, 'geometry');
      if (geometry !== undefined) out.children.push(this.geometry(geometry, `${id}/geometry`));
      for (const pivot of ['x_pivot', 'zx_pivot'] as const) {
        const value = getValue(node, pivot);
        if (value !== undefined) {
          details.push(pivot);
          out.children.push(this.pivot(value, `${id}/${pivot}`, pivot));
        }
      }
      const anchors = deref(this.doc, getValue(node, 'anchors')).node;
      if (isSeq(anchors)) {
        anchors.items.forEach((a, i) =>
          out.children.push(this.anchorNode(a, `${id}/anchors/${i}`)),
        );
      }
      const children = deref(this.doc, getValue(node, 'children')).node;
      if (isSeq(children)) {
        children.items.forEach((c, i) =>
          out.children.push(this.entity(c, `${id}/children/${i}`, 'entity')),
        );
      }
      if (kind === 'template') details.unshift(out.anchor ? `template ${out.label}` : 'template');
      if (details.length > 0) out.detail = details.join(', ');
      if (kind === 'template' && out.anchor) out.label = out.anchor.name;
      else if (name === undefined) return this.byAnchor(out);
      return out;
    } finally {
      this.stack.delete(node);
    }
  }

  private geometry(raw: unknown, id: string): OutlineNode {
    const out = this.base(id, 'geometry', 'geometry', raw);
    const { node } = deref(this.doc, raw);
    if (isSeq(node)) {
      node.items.forEach((obj, i) => out.children.push(this.object(obj, `${id}/${i}`)));
      out.detail = `${node.items.length} object${node.items.length === 1 ? '' : 's'}`;
    }
    return this.byAnchor(out);
  }

  private object(raw: unknown, id: string): OutlineNode {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return this.base(id, 'unknown', 'object', raw);
    const shape = keysOf(node).find((k) => (SHAPE_KEYS as readonly string[]).includes(k));
    const out = this.base(id, 'object', shape ?? '(no shape)', raw);
    const material = getValue(node, 'material');
    if (material !== undefined) {
      out.detail = this.materialSummary(material);
      const m = deref(this.doc, material);
      if (m.alias) {
        out.material = { alias: m.alias };
        this.materials.set(out, m.node);
      }
    }
    return this.byAnchor(out);
  }

  private pivot(raw: unknown, id: string, kind: string): OutlineNode {
    const { node } = deref(this.doc, raw);
    let detail: string | undefined;
    if (isMap(node)) {
      const target = deref(this.doc, getValue(node, 'target')).node;
      if (isMap(target)) {
        const [type] = keysOf(target);
        if (type) {
          detail =
            type === 'sun'
              ? 'target: sun'
              : `target ${type}: ${brief(this.doc, getValue(target, type))}`;
        }
      }
    }
    return this.byAnchor(this.base(id, 'pivot', kind, raw, detail ? { detail } : {}));
  }

  private anchorNode(raw: unknown, id: string): OutlineNode {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return this.base(id, 'unknown', 'anchor', raw);
    const name = getText(this.doc, node, 'name');
    const position = getValue(node, 'position');
    const detail = position !== undefined ? brief(this.doc, position) : 'hyperboloid_image_focals';
    return this.base(id, 'anchor', name === undefined ? '(unnamed)' : String(name), raw, {
      detail,
    });
  }

  /** e.g. `mirror`, `front: mirror / back: matte`. spec: solstice-format.md#material */
  private materialSummary(raw: unknown): string {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return '?';
    const keys = keysOf(node);
    if (keys.includes('front') || keys.includes('back')) {
      const side = (k: string): string => {
        const v = deref(this.doc, getValue(node, k)).node;
        return isMap(v) ? (keysOf(v)[0] ?? '?') : '?';
      };
      return `front: ${side('front')} / back: ${side('back')}`;
    }
    return keys[0] ?? '?';
  }

  /** spec: solstice-format.md#sun */
  private sunSummary(raw: unknown): string {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return '';
    // As written: Solstice reads the text (Q13), not the YAML 1.1 value.
    const dni = getText(this.doc, node, 'dni');
    const parts = [dni === undefined ? 'dni missing' : `dni ${dni}`];
    const shape = keysOf(node).find((k) => ['pillbox', 'gaussian', 'buie'].includes(k));
    parts.push(shape ?? 'point source');
    return parts.join(', ');
  }
}

/** Build the outline tree of a Solstice document (document order). */
export function buildOutline(doc: Document): OutlineNode[] {
  return new Builder(doc).build();
}

/** Outline nodes from a root to the node with this id, or undefined. */
export function pathTo(nodes: readonly OutlineNode[], id: string): OutlineNode[] | undefined {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const rest = pathTo(n.children, id);
    if (rest) return [n, ...rest];
  }
  return undefined;
}

/** Depth-first search by id. */
export function findNode(nodes: readonly OutlineNode[], id: string): OutlineNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findNode(n.children, id);
    if (hit) return hit;
  }
  return undefined;
}
