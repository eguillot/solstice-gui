import { isAlias, isMap, isPair, isScalar, isSeq, visit, YAMLMap, type Document } from 'yaml';
import { fromTransform, IDENTITY, type Mat34, type Vec3 } from '../geometry/transform';
import { readAnchors } from '../schema/anchor';
import { entityName, readEntity } from '../schema/entity';
import { normalMapsOf, readMaterial } from '../schema/material';
import { readAtmosphere, readMedium } from '../schema/medium';
import { asMap, readParams, readSpectrumList, type ParamValues } from '../schema/params';
import { isSupportedShape, readShapeParams, type SupportedShape } from '../schema/shapes';
import { readPivot, type PivotValues } from '../schema/pivot';
import { readSun } from '../schema/sun';
import { TRANSFORM } from '../schema/transform';
import { aliasUsage } from '../yaml/aliases';
import { anchorOf, deref, getText, getValue, keysOf, nodeRange } from '../yaml/nodes';
import { integerOf } from '../yaml/numbers';
import type { Polyclip } from '../geometry/clip/polyclip';
import type { Diagnostic } from '../yaml/types';
import { MATERIAL_KEYS, SHAPE_KEYS } from './outline';

/** Shapes a normal map is defined on (spec: solstice-format.md#normal-map). */
const QUADRICS: readonly string[] = [
  'hemisphere',
  'hyperbol',
  'parabol',
  'plane',
  'parabolic-cylinder',
];

/**
 * Renderable view of a Solstice document: the instantiated entity tree
 * (templates only through their instances), with local transforms and
 * validated shape parameters. Ids match the outline ids so that selection is
 * shared between the tree and the 3D view.
 * spec: solstice-format.md#entity
 */

export type MaterialKind = (typeof MATERIAL_KEYS)[number] | 'unknown';

export interface SceneObject {
  id: string;
  /** `<entity name> <shape>`, to prefix diagnostics found later (meshing). */
  label: string;
  shape: string;
  /** Validated parameters when the shape is supported and valid. */
  params?: ParamValues & { shape: SupportedShape };
  /** Polyclips of a valid quadric. */
  clips?: readonly Polyclip[];
  /** Solstice front/back material kinds (equal for single-sided materials). */
  front: MaterialKind;
  back: MaterialKind;
  /** Paths of the material's normal maps, as written. spec: solstice-format.md#normal-map */
  normalMaps?: readonly string[];
  /** Object transform, relative to the entity. */
  transform: Mat34;
}

/** A valid anchor of an entity. spec: solstice-format.md#anchors */
export interface SceneAnchor {
  /** Outline id: `<entity id>/anchors/<index>`. */
  id: string;
  name: string;
  /** In the entity frame. */
  position: Vec3;
}

/** A pivot's target, an anchor resolved to the outline id of one anchor instance. */
export type ScenePivotTarget =
  | { type: 'anchor'; anchorId: string }
  | { type: 'direction'; direction: Vec3 }
  | { type: 'position'; position: Vec3 }
  | { type: 'sun' };

/** A valid pivot whose target resolves. spec: solstice-format.md#pivots */
export type ScenePivot = Omit<PivotValues, 'target'> & {
  target: ScenePivotTarget;
  /** `entity <name> <kind>`, to prefix solving diagnostics. */
  label: string;
};

export interface SceneEntity {
  id: string;
  name: string;
  /** Entity transform, relative to its parent. */
  transform: Mat34;
  pivot?: 'x_pivot' | 'zx_pivot';
  /** Set when the pivot is valid and its target resolves: what solving needs. */
  pivotSpec?: ScenePivot;
  primary: boolean;
  objects: SceneObject[];
  anchors: SceneAnchor[];
  children: SceneEntity[];
}

export interface SceneModel {
  roots: SceneEntity[];
  diagnostics: Diagnostic[];
}

class SceneBuilder {
  readonly diagnostics: Diagnostic[] = [];
  private readonly unsupported = new Map<string, number>();
  private readonly stack = new Set<unknown>();
  /** Aliases already reported as used inside their own anchor. */
  private readonly cycles = new Set<unknown>();
  /** Anchor lists already reported: template instances share them. */
  private readonly reportedAnchors = new Set<unknown>();
  /** Materials, descriptors and media already validated: aliases share them. */
  private readonly checkedMaterials = new Set<unknown>();
  /**
   * Sun nodes the parser reads: top-level `sun` values and pivot `sun`
   * targets of read entities (with the node to report on).
   */
  private readonly suns: { node: unknown; at: unknown }[] = [];
  /** Walking an unused template: Solstice reads none of it. */
  private unused = false;
  /** Objects already validated: shared geometries are reported once. */
  private readonly checkedObjects = new Set<unknown>();
  /** The top-level entity being read: index in the document and name (`self`). */
  private top: { index: number; name: string } | null = null;
  /** Pivots aiming at an anchor, resolved once every entity is read. */
  private readonly anchorTargets: {
    entity: SceneEntity;
    pivot: PivotValues & { target: { type: 'anchor' } };
    top: { index: number; name: string };
    label: string;
  }[] = [];

  constructor(
    private readonly doc: Document,
    private readonly entitiesOnly: boolean,
  ) {}

  build(): SceneModel {
    const roots: SceneEntity[] = [];
    const root = this.doc.contents;
    if (isSeq(root)) {
      if (!this.entitiesOnly) this.topLevel(root.items);
      const names = new Map<string, number>();
      root.items.forEach((item, i) => {
        if (!isMap(item) || item.items.length !== 1) return;
        const value = getValue(item, 'entity');
        if (value === undefined) return;
        this.sibling(names, value, 'at the top level');
        this.top = {
          index: i,
          name: getText(this.doc, asMapOrEmpty(this.doc, value), 'name') ?? '',
        };
        const e = this.entity(value, `${i}/entity`, false);
        this.top = null;
        if (e) roots.push(e);
      });
      this.resolveAnchorTargets(roots);
      if (!this.entitiesOnly) this.unusedTemplates(root.items);
      this.unreadCycles();
      this.checkSuns();
    } else if ((root === null || root === undefined) && this.doc.errors.length === 0) {
      // spec: solstice-format.md#top-level — a scene needs at least its sun.
      this.diagnostics.push({
        severity: 'error',
        message: 'the document is empty (a scene needs at least a `sun`)',
        spec: 'top-level',
      });
    } else if (root !== null && root !== undefined) {
      // spec: solstice-format.md#top-level — the document is a list of items.
      this.error(
        'the document must be a list of items (`- sun: …`, `- entity: …`)',
        root,
        'top-level',
      );
    }
    if (this.unsupported.size > 0) {
      const list = [...this.unsupported].map(([s, n]) => `${s} ×${n}`).join(', ');
      this.diagnostics.push({
        severity: 'info',
        message: `Not rendered yet: ${list}.`,
      });
    }
    return { roots, diagnostics: once(this.diagnostics) };
  }

  /**
   * spec: solstice-format.md#pivots — resolve `target: {anchor: …}`.
   * [PARSER] `solparser_find_anchor`: the identifier is split on `.`, the
   * last part names the anchor, the others a path of entity names from a
   * top-level entity. Without `self.`, it is resolved when the pivot is read
   * (`parse_anchor_alias`), when only the top-level entities above it are
   * registered (`entity_register_name` runs once an entity is read). With
   * `self.`, it is resolved once the enclosing top-level entity is read
   * (`flush_deferred_target_aliases`), `self` standing for its name.
   * [ANIM] `pivot_solve_*_point`: an anchor that moves with a pivot
   * (`is_after_pivot`) cannot be aimed at, and Solstice fails to place the
   * entities.
   */
  private resolveAnchorTargets(roots: readonly SceneEntity[]): void {
    const anchors = new Map<SceneAnchor, { entity: SceneEntity; pivot?: SceneEntity }>();
    const index = (e: SceneEntity, pivot: SceneEntity | undefined) => {
      const p = e.pivot ? e : pivot;
      e.anchors.forEach((a) => anchors.set(a, p ? { entity: e, pivot: p } : { entity: e }));
      e.children.forEach((c) => index(c, p));
    };
    roots.forEach((r) => index(r, undefined));
    const topIndex = (e: SceneEntity) => Number(e.id.slice(0, e.id.indexOf('/')));
    // The first entity of each name in a list, made once: every heliostat of a
    // field looks its anchor up among all of them.
    const named = new Map<readonly SceneEntity[], Map<string, SceneEntity>>();
    const byName = (list: readonly SceneEntity[]) => {
      let names = named.get(list);
      if (!names) {
        names = new Map();
        for (const e of list) if (!names.has(e.name)) names.set(e.name, e);
        named.set(list, names);
      }
      return names;
    };
    /** `visible` tells which top-level entities Solstice has read. */
    const find = (identifier: string, visible: (root: SceneEntity) => boolean) => {
      const dot = identifier.lastIndexOf('.');
      if (dot < 0) return undefined;
      const path = identifier
        .slice(0, dot)
        .split('.')
        .filter((t) => t !== ''); // strtok
      const anchorName = identifier.slice(dot + 1);
      let list = roots;
      let entity: SceneEntity | undefined;
      for (const name of path) {
        entity = byName(list).get(name);
        // The first root of a name comes before the others: when it is not
        // read yet, none is.
        if (!entity || (list === roots && !visible(entity))) return undefined;
        list = entity.children;
      }
      return entity?.anchors.find((a) => a.name === anchorName);
    };
    for (const { entity, pivot, top, label } of this.anchorTargets) {
      const written = pivot.target.identifier;
      const self = written.startsWith('self.');
      const identifier = self ? `${top.name}${written.slice(4)}` : written;
      const anchor = find(identifier, (root) =>
        self ? topIndex(root) <= top.index : topIndex(root) < top.index,
      );
      const report = (severity: 'error' | 'warning', message: string) => {
        const d: Diagnostic = { severity, message: `${label} target: ${message}`, spec: 'pivots' };
        const range = pivot.target.range ?? pivot.range;
        if (range) d.range = range;
        this.diagnostics.push(d);
      };
      if (!anchor) {
        const later = !self && find(identifier, () => true);
        report(
          'error',
          `undefined anchor \`${written}\`` +
            (later
              ? ' (Solstice resolves an identifier without `self.` when it reads the pivot: the entity must come earlier in the file; inside the same top-level entity, write `self.…`)'
              : ''),
        );
        continue;
      }
      const where = anchors.get(anchor);
      if (where?.pivot) {
        report(
          'error',
          `the anchor \`${written}\` moves with the pivot of entity ${where.pivot.name}: Solstice cannot aim at it`,
        );
        continue;
      }
      if (self && pivot.kind === 'zx_pivot') {
        // D16: flush_deferred_target_aliases writes the anchor into x_pivots. TODO(verify): Q17
        report(
          'warning',
          `Solstice does not resolve a \`self.\` anchor for a zx_pivot (D16); shown aiming at \`${written}\``,
        );
      }
      entity.pivotSpec = { ...pivot, target: { type: 'anchor', anchorId: anchor.id }, label };
    }
  }

  /**
   * spec: solstice-format.md#top-level — templates are parsed only when
   * referenced, so an unreferenced invalid template is accepted by Solstice:
   * its problems are warnings. Referenced ones are checked through their
   * instances.
   */
  private unusedTemplates(items: readonly unknown[]): void {
    const usage = aliasUsage(this.doc);
    this.unused = true;
    items.forEach((item, i) => {
      if (!isMap(item) || item.items.length !== 1) return;
      const value = getValue(item, 'template');
      if (value === undefined) return;
      const anchor = anchorOf(value);
      if (anchor && (usage.get(anchor) ?? 0) > 0) return;
      const from = this.diagnostics.length;
      this.entity(value, `${i}/template`, false);
      for (const d of this.diagnostics.slice(from)) {
        if (d.severity !== 'error') continue;
        d.severity = 'warning';
        d.message = `unused template (Solstice does not read it): ${d.message}`;
      }
    });
    this.unused = false;
  }

  /**
   * spec: solstice-format.md#top-level — a spectrum item is parsed only
   * where an alias uses it, with that use's bounds; an unused one is still
   * checked, as warnings.
   */
  private spectrum(value: unknown, usage: ReadonlyMap<string, number>): void {
    const anchor = anchorOf(value);
    if (anchor && (usage.get(anchor) ?? 0) > 0) return;
    for (const d of readSpectrumList(
      this.doc,
      value,
      anchor ? `spectrum &${anchor}` : 'spectrum',
    )) {
      if (d.severity === 'error') {
        d.severity = 'warning';
        d.message = `unused spectrum (Solstice does not read it): ${d.message}`;
      }
      this.diagnostics.push(d);
    }
  }

  /**
   * spec: solstice-format.md#top-level, #pivots — exactly one sun. A pivot's
   * `sun` target is parsed as a sun (`parse_sun`): it must be the very node
   * of the top-level sun, i.e. an alias to it; any other node is a second
   * sun. An inline target with no top-level sun is that sun.
   */
  private checkSuns(): void {
    const distinct = new Map<unknown, unknown>();
    for (const s of this.suns) if (!distinct.has(s.node)) distinct.set(s.node, s.at);
    const ordered = [...distinct].sort(
      ([a], [b]) => (nodeRange(a)?.[0] ?? 0) - (nodeRange(b)?.[0] ?? 0),
    );
    if (ordered.length === 0) {
      this.diagnostics.push({
        severity: 'error',
        message: 'no sun definition (exactly one `sun` is required)',
        spec: 'top-level',
      });
    }
    for (const [, at] of ordered.slice(1)) {
      this.error(
        'a sun is already defined (exactly one sun: a pivot `sun` target must be an alias to it)',
        at,
        'top-level',
      );
    }
  }

  /**
   * An entity among its own descendants (`&t … children: [*t]`). libyaml
   * builds the loop, and `parse_children` follows it without end.
   */
  private cycle(alias: unknown): void {
    if (!isAlias(alias) || this.cycles.has(alias)) return;
    this.cycles.add(alias);
    const { source } = alias;
    this.error(
      `\`*${source}\` is used inside \`&${source}\`: it would contain itself`,
      alias,
      'entity',
    );
  }

  /**
   * The loops of templates that no entity uses: Solstice does not read them
   * (spec: solstice-format.md#top-level), so they are warnings.
   */
  private unreadCycles(): void {
    visit(this.doc, {
      Alias: (_, alias, path) => {
        const pair = path[path.length - 2];
        if (!isPair(pair) || !isScalar(pair.key) || pair.key.value !== 'children') return;
        const { node } = deref(this.doc, alias);
        if (this.cycles.has(alias) || !path.some((p) => p === node)) return;
        const from = this.diagnostics.length;
        this.cycle(alias);
        for (const d of this.diagnostics.slice(from)) {
          d.severity = 'warning';
          d.message = `unused template (Solstice does not read it): ${d.message}`;
        }
      },
    });
  }

  /** spec: solstice-format.md#entity — names are unique among siblings. */
  private sibling(names: Map<string, number>, raw: unknown, where: string): void {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return;
    const name = entityName(this.doc, node);
    if (!name) return;
    const n = (names.get(name) ?? 0) + 1;
    names.set(name, n);
    if (n === 2) {
      this.error(
        `entity ${name}: another entity has this name ${where}`,
        getValue(node, 'name'),
        'entity',
      );
    }
  }

  /**
   * Top-level sun and materials. spec: solstice-format.md#top-level — exactly
   * one `sun`; top-level materials are parsed, so validated, even unused.
   */
  private topLevel(items: readonly unknown[]): void {
    const usage = aliasUsage(this.doc);
    let suns = 0;
    let atmospheres = 0;
    items.forEach((item, i) => {
      if (!isMap(item) || item.items.length !== 1) {
        // A broken item after a YAML syntax error is that error's echo.
        if (this.doc.errors.length > 0) return;
        this.error(
          'each item must be a mapping with exactly one key (`- sun: …`)',
          item,
          'top-level',
        );
        return;
      }
      const key = keysOf(item)[0] ?? '';
      if (!(TOP_LEVEL as readonly string[]).includes(key)) {
        this.error(`unknown item \`${key}\``, item, 'top-level');
      }
      if (key === 'atmosphere' && ++atmospheres > 1) {
        this.error('an atmosphere is already defined (at most one)', item, 'top-level');
      } else if (key === 'atmosphere') {
        this.diagnostics.push(...readAtmosphere(this.doc, getValue(item, key)));
      }
      const value = getValue(item, key);
      if (key === 'medium') {
        const anchor = anchorOf(value);
        this.diagnostics.push(
          ...readMedium(
            this.doc,
            value,
            anchor ? `medium &${anchor}` : 'medium',
            this.checkedMaterials,
          ),
        );
      }
      if (key === 'spectrum') this.spectrum(value, usage);
      const geometry = getValue(item, 'geometry');
      if (geometry !== undefined) {
        // spec: #top-level — parsed, so validated, even when no entity uses it.
        const anchor = anchorOf(geometry);
        this.objects(geometry, `${i}/geometry`, anchor ? `geometry &${anchor}` : 'geometry');
      }
      const sun = getValue(item, 'sun');
      if (sun !== undefined) {
        if (++suns === 1) this.diagnostics.push(...readSun(this.doc, sun));
        this.suns.push({ node: deref(this.doc, sun).node ?? sun, at: item });
      }
      const material = getValue(item, 'material');
      if (material !== undefined) {
        const anchor = anchorOf(material);
        this.diagnostics.push(
          ...readMaterial(
            this.doc,
            material,
            anchor ? `material &${anchor}` : 'material',
            this.checkedMaterials,
          ),
        );
      }
    });
  }

  private error(message: string, node: unknown, spec: string): void {
    const d: Diagnostic = { severity: 'error', message, spec };
    const range = nodeRange(node);
    if (range) d.range = range;
    this.diagnostics.push(d);
  }

  private transform(map: YAMLMap, context: string): Mat34 {
    const raw = getValue(map, 'transform');
    if (raw === undefined) return IDENTITY;
    const { map: t, diagnostics } = asMap(this.doc, raw, `${context} transform`, 'transform');
    this.diagnostics.push(...diagnostics);
    if (!t) return IDENTITY;
    const r = readParams(this.doc, t, TRANSFORM, `${context} transform`);
    this.diagnostics.push(...r.diagnostics);
    return fromTransform(
      r.values.translation as number[] | undefined as Vec3 | undefined,
      r.values.rotation as number[] | undefined as Vec3 | undefined,
    );
  }

  /** `parentPivot`: the parent entity holds a pivot (spec: #entity, D15). */
  private entity(raw: unknown, id: string, parentPivot: boolean): SceneEntity | undefined {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) {
      this.error('an entity must be a mapping', node ?? raw, 'entity');
      return undefined;
    }
    if (this.stack.has(node)) {
      this.cycle(raw);
      return undefined;
    }
    this.stack.add(node);
    try {
      const name = getText(this.doc, node, 'name') ?? '(unnamed)';
      this.diagnostics.push(...readEntity(this.doc, node, `entity ${name}`));
      const out: SceneEntity = {
        id,
        name,
        transform: this.transform(node, `entity ${name}`),
        primary: integerOf(deref(this.doc, getValue(node, 'primary')).node) === 1,
        objects: [],
        anchors: [],
        children: [],
      };
      for (const pivot of ['x_pivot', 'zx_pivot'] as const) {
        const value = getValue(node, pivot);
        if (value === undefined) continue;
        out.pivot = pivot;
        const r = readPivot(this.doc, pivot, value, `entity ${name}`);
        this.diagnostics.push(...r.diagnostics);
        const label = `entity ${name} ${pivot}`;
        if (r.pivot && r.pivot.target.type !== 'anchor') {
          out.pivotSpec = { ...r.pivot, target: r.pivot.target, label };
        } else if (r.pivot?.target.type === 'anchor' && this.top && !this.unused) {
          this.anchorTargets.push({
            entity: out,
            pivot: { ...r.pivot, target: r.pivot.target },
            top: this.top,
            label,
          });
        }
        const target = deref(this.doc, getValue(asMapOrEmpty(this.doc, value), 'target')).node;
        const sun = isMap(target) ? getValue(target, 'sun') : undefined;
        if (sun !== undefined && !this.unused) {
          this.suns.push({ node: deref(this.doc, sun).node ?? sun, at: sun });
        }
        // Only a direct child: Solstice accepts a pivot deeper under a pivot (D15, Q8 resolved).
        if (parentPivot) {
          this.error(
            `entity ${name}: a pivot cannot be the child of another pivot`,
            node,
            'entity',
          );
        }
      }
      const rawAnchors = getValue(node, 'anchors');
      if (rawAnchors !== undefined) {
        const a = readAnchors(this.doc, rawAnchors, `entity ${name}`);
        const key = deref(this.doc, rawAnchors).node ?? rawAnchors;
        if (!this.reportedAnchors.has(key)) this.diagnostics.push(...a.diagnostics);
        this.reportedAnchors.add(key);
        out.anchors = a.anchors.map(({ index, name: n, position }) => ({
          id: `${id}/anchors/${index}`,
          name: n,
          position,
        }));
      }
      const geometry = getValue(node, 'geometry');
      if (geometry !== undefined && !this.entitiesOnly)
        out.objects = this.objects(geometry, `${id}/geometry`, name);
      const rawChildren = getValue(node, 'children');
      const children = deref(this.doc, rawChildren).node;
      if (isSeq(children)) {
        const names = new Map<string, number>();
        children.items.forEach((c, k) => {
          this.sibling(names, c, `among the children of ${name}`);
          const e = this.entity(c, `${id}/children/${k}`, out.pivot !== undefined);
          if (e) out.children.push(e);
        });
      } else if (rawChildren !== undefined) {
        this.error(
          `entity ${name}: \`children\` must be a list of entities`,
          children ?? rawChildren,
          'entity',
        );
      }
      return out;
    } finally {
      this.stack.delete(node);
    }
  }

  /** The objects of a geometry list. spec: solstice-format.md#geometry */
  private objects(raw: unknown, id: string, owner: string): SceneObject[] {
    const { node } = deref(this.doc, raw);
    if (!isSeq(node)) {
      this.error(`${owner}: \`geometry\` must be a list of objects`, node ?? raw, 'geometry');
      return [];
    }
    const out: SceneObject[] = [];
    node.items.forEach((obj, j) => {
      const from = this.diagnostics.length;
      const o = this.object(obj, `${id}/${j}`, owner);
      if (o) out.push(o);
      // A geometry shared through aliases (templates, `*facet`) is reported once.
      const key = deref(this.doc, obj).node ?? obj;
      if (this.checkedObjects.has(key)) this.diagnostics.length = from;
      this.checkedObjects.add(key);
    });
    return out;
  }

  private object(raw: unknown, id: string, entityName: string): SceneObject | undefined {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) {
      this.error(
        `${entityName}: an object must be a mapping (shape, material, transform)`,
        node ?? raw,
        'geometry',
      );
      return undefined;
    }
    const keys = keysOf(node);
    const shapes = keys.filter((k) => (SHAPE_KEYS as readonly string[]).includes(k));
    for (const k of keys) {
      if (!shapes.includes(k) && k !== 'material' && k !== 'transform') {
        this.error(`${entityName} object: unknown parameter \`${k}\``, node, 'geometry');
      }
    }
    if (shapes.length !== 1) {
      this.error(
        shapes.length === 0
          ? `${entityName} object: missing shape (${SHAPE_KEYS.join(', ')})`
          : `${entityName} object: only one shape per object (found ${shapes.join(', ')})`,
        node,
        'geometry',
      );
    }
    const shape = shapes[0];
    if (!shape) return undefined;
    const material = getValue(node, 'material');
    const images = normalMapsOf(this.doc, material);
    // spec: solstice-format.md#geometry — an object is a shape and a material.
    if (material === undefined) {
      this.error(`${entityName} ${shape}: missing required \`material\``, node, 'geometry');
    } else {
      this.diagnostics.push(
        ...readMaterial(this.doc, material, `${entityName} material`, this.checkedMaterials),
      );
      // spec: solstice-format.md#normal-map — mapped in the quadrics' {X, Y}
      // plane; undefined on a mesh shape: a warning, Solstice accepts it.
      if (!QUADRICS.includes(shape) && images.length > 0) {
        const d: Diagnostic = {
          severity: 'warning',
          message: `${entityName} ${shape}: a normal map is only defined on quadric shapes (${QUADRICS.join(', ')})`,
          spec: 'normal-map',
        };
        const range = nodeRange(material);
        if (range) d.range = range;
        this.diagnostics.push(d);
      }
    }
    const [front, back] = this.materialKinds(material);
    const out: SceneObject = {
      id,
      label: `${entityName} ${shape}`,
      shape,
      front,
      back,
      transform: this.transform(node, `${entityName} object`),
    };
    const paths = images.filter((p) => p !== undefined);
    if (paths.length > 0) out.normalMaps = paths;
    if (!isSupportedShape(shape)) {
      this.unsupported.set(shape, (this.unsupported.get(shape) ?? 0) + 1);
      return out;
    }
    const { map, diagnostics } = asMap(
      this.doc,
      getValue(node, shape),
      `${entityName} ${shape}`,
      shape,
    );
    this.diagnostics.push(...diagnostics);
    if (!map) return out;
    const r = readShapeParams(this.doc, shape, map);
    r.diagnostics.forEach((d) => (d.message = `${entityName}: ${d.message}`));
    this.diagnostics.push(...r.diagnostics);
    if (!r.notDrawable && !r.diagnostics.some((d) => d.severity === 'error')) {
      out.params = { ...r.values, shape };
      if (r.clips) out.clips = r.clips;
    }
    return out;
  }

  /** spec: solstice-format.md#material */
  private materialKinds(raw: unknown): [MaterialKind, MaterialKind] {
    const { node } = deref(this.doc, raw);
    if (!isMap(node)) return ['unknown', 'unknown'];
    const kindOf = (descriptor: unknown): MaterialKind => {
      const d = deref(this.doc, descriptor).node;
      const key = isMap(d) ? keysOf(d)[0] : undefined;
      return key && (MATERIAL_KEYS as readonly string[]).includes(key)
        ? (key as MaterialKind)
        : 'unknown';
    };
    const keys = keysOf(node);
    if (keys.includes('front') || keys.includes('back')) {
      return [kindOf(getValue(node, 'front')), kindOf(getValue(node, 'back'))];
    }
    const k = kindOf(node);
    return [k, k];
  }
}

/** The mapping a value stands for, or an empty one. */
function asMapOrEmpty(doc: Document, raw: unknown): YAMLMap {
  const { node } = deref(doc, raw);
  return isMap(node) ? node : new YAMLMap();
}

/** spec: solstice-format.md#top-level */
const TOP_LEVEL = [
  'sun',
  'atmosphere',
  'entity',
  'template',
  'geometry',
  'material',
  'medium',
  'spectrum',
] as const;

/** Each diagnostic once: template instances repeat the same ones. */
function once(diagnostics: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  return diagnostics.filter((d) => {
    const k = `${d.severity}|${d.message}|${d.range?.join(':') ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * `entitiesOnly`: the entities without their objects, for who only needs their
 * places and pivots. The diagnostics are then not those of the scene.
 */
export function buildSceneModel(
  doc: Document,
  { entitiesOnly = false }: { entitiesOnly?: boolean } = {},
): SceneModel {
  return new SceneBuilder(doc, entitiesOnly).build();
}

/** All STL paths referenced by rendered objects (for asset loading). */
export const stlPaths = (model: SceneModel): string[] =>
  collect(model, (o) => (o.params?.shape === 'stl' ? [String(o.params.path)] : []));

/**
 * All normal map paths of the entities' materials: Solstice reads an image
 * when it creates the material of an object (`solstice_material.c`), so not
 * those of an unused material. spec: solstice-format.md#normal-map
 */
export const normalMapPaths = (model: SceneModel): string[] =>
  collect(model, (o) => o.normalMaps ?? []);

function collect(model: SceneModel, of: (o: SceneObject) => readonly string[]): string[] {
  const out = new Set<string>();
  const walk = (e: SceneEntity) => {
    for (const o of e.objects) for (const path of of(o)) out.add(path);
    e.children.forEach(walk);
  };
  model.roots.forEach(walk);
  return [...out];
}
