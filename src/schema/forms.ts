import { isMap, isPair, isSeq, visit, type Document, type YAMLMap } from 'yaml';
import type { OutlineKind } from '../model/outline';
import { SHAPE_KEYS } from '../model/outline';
import { locate } from '../model/locate';
import { siblingNames } from '../model/names';
import { deref, getValue, keysOf, scalarText } from '../yaml/nodes';
import { ANCHOR, POSITION_MISSING } from './anchor';
import { ENTITY } from './entity';
import { PIVOT_SCHEMAS, TARGET, type PivotKind } from './pivot';
import {
  carriedKeys,
  emptyDescriptor,
  isMaterialKind,
  MATERIAL_SCHEMAS,
  mediaOf,
  NORMAL_MAP_PARAMS,
} from './material';
import type { ParamSchema } from './params';
import { FOCALS, isSupportedShape, SHAPE_SCHEMAS } from './shapes';
import { ATMOSPHERE, MEDIUM } from './medium';
import { isSunShape, SUN, SUN_SHAPES } from './sun';
import { TRANSFORM } from './transform';

/**
 * Form sections of a selected node, derived from the declarative schemas:
 * the form shows what the validator checks, with the same bounds and spec.
 */
export interface FormSection {
  title: string;
  /** Anchor in docs/solstice-format.md. */
  spec: string;
  /** Mapping the key paths start from (the selected entity or object). */
  base: YAMLMap;
  /** Keys leading from `base` to the section's mapping, e.g. `['transform']`. */
  prefix: string[];
  /** Parameters edited here (a clip list has its own editor: `clip`). */
  schema: ParamSchema;
  /** The kind of the section's node, when the form can switch it. */
  choice?: KindChoice;
  /**
   * The value of `path` as a whole is chosen here: an alias to one of the
   * file's top-level items `kind`, or a new one of its own (`create`).
   */
  reference?: {
    path: string[];
    kind: 'material' | 'medium';
    create: readonly { label: string; value: string }[];
  };
  /** A material's sides, switched on its first section: the material mapping's path. */
  sides?: string[];
  /** Values a field may not take: the names of the node's siblings. */
  taken?: Readonly<Record<string, readonly string[]>>;
  /** Pivot target identifiers (`anchor: a.b.c`) that mention `name`, for a `name` field. */
  references?: (name: string) => string[];
  /**
   * An optional structured key the section stands for (e.g. a `normal_map`):
   * its path under `base`. Absent, typing a field adds it; present, it can go.
   */
  optional?: string[];
  /** The shape's polyclip list (spec: #clip): its path under `base`, and whether it is required. */
  clip?: { path: string[]; required: boolean };
}

/**
 * A kind key that the form can switch (sun shape, material descriptor): the
 * key of a mapping at `path` under the section's base. spec: the section's.
 */
export interface KindChoice {
  /** Name shown on the selector, e.g. `shape`. */
  label: string;
  path: string[];
  /** Current kind; undefined when an optional kind is not set. */
  current?: string;
  options: readonly string[];
  /** Label of "no kind", when the kind is optional (e.g. a point-source sun). */
  none?: string;
  /** Set when a kind is required and none is chosen: what the diagnostics say. */
  missing?: string;
  /** Keys of the old value kept by a switch. */
  carry: (from: string, to: string) => string[];
  /** Value of a new kind. */
  empty: (kind: string) => string;
}

const hasClip = (shape: string) =>
  isSupportedShape(shape) && 'clip' in (SHAPE_SCHEMAS[shape] as ParamSchema);

function editable(schema: ParamSchema): ParamSchema {
  return Object.fromEntries(Object.entries(schema).filter(([, p]) => p.type !== 'external'));
}

/**
 * Sections of a material (spec: solstice-format.md#material) at `prefix`
 * under `base`: one per descriptor, `front` and `back` for a double-sided
 * one. `material` is the material mapping, aliases resolved: it names the
 * descriptors, while the fields keep their path through any alias, so that
 * the alias policy applies to them.
 */
function materialSections(
  doc: Document,
  base: YAMLMap,
  prefix: string[],
  material: unknown,
): FormSection[] {
  const m = deref(doc, material).node;
  if (!isMap(m)) return [];
  const keys = keysOf(m);
  const sides = keys.includes('front') || keys.includes('back') ? ['front', 'back'] : [undefined];
  const out: FormSection[] = [];
  for (const side of sides) {
    const at = side ? deref(doc, getValue(m, side)).node : m;
    if (!isMap(at)) continue;
    const kind = keysOf(at)[0];
    if (kind === undefined || !isMaterialKind(kind)) continue;
    const path = [...prefix, ...(side ? [side] : [])];
    out.push({
      ...(out.length === 0 ? { sides: prefix } : {}),
      title: side ? `${side}: ${kind}` : kind,
      spec: 'material',
      base,
      prefix: [...path, kind],
      // virtual and dielectric have no scalar parameter: only the selector.
      schema: MATERIAL_SCHEMAS[kind],
      choice: {
        label: side ? `${side} descriptor` : 'descriptor',
        path,
        current: kind,
        options: Object.keys(MATERIAL_SCHEMAS),
        carry: carriedKeys,
        empty: emptyDescriptor,
      },
    });
    // spec: solstice-format.md#medium — on both sides of the interface.
    for (const key of mediaOf(kind)) {
      const params = deref(doc, getValue(at, kind)).node;
      const present = isMap(params) && getValue(params, key) !== undefined;
      const medium = [...path, kind, key];
      out.push({
        title: side ? `${side}: ${key}` : key,
        spec: 'medium',
        base,
        prefix: medium,
        schema: present ? MEDIUM : {},
        reference: {
          path: medium,
          kind: 'medium',
          create: [{ label: 'medium', value: '{}' }],
        },
      });
    }
    // spec: solstice-format.md#normal-map — on every descriptor but `virtual`.
    if (kind !== 'virtual') {
      const image = [...path, kind, 'normal_map'];
      out.push({
        title: side ? `${side}: normal_map` : 'normal_map',
        spec: 'normal-map',
        base,
        prefix: image,
        schema: NORMAL_MAP_PARAMS,
        optional: image,
      });
    }
  }
  return out;
}

/**
 * A top-level spectrum (spec: solstice-format.md#spectrum): the list is the
 * value of its item `- spectrum: …`, which serves as the section's base.
 */
function spectrumSections(node: unknown, doc: Document): FormSection[] {
  const root = doc.contents;
  if (!isSeq(root)) return [];
  const item = root.items.find((i) => isMap(i) && getValue(i, 'spectrum') === node);
  if (!isMap(item)) return [];
  return [
    {
      title: 'spectrum',
      spec: 'spectrum',
      base: item,
      prefix: [],
      // Its bounds depend on where it is used: here only the spectrum's own.
      schema: { spectrum: { type: 'spectrum', spec: 'spectrum' } },
    },
  ];
}

/**
 * Pivot targets `target: {anchor: <identifier>}` whose identifier has a
 * segment `name` (spec: solstice-format.md#pivots): a rename leaves them as
 * they are, so the form says which ones mention the name.
 */
function referencesTo(doc: Document): (name: string) => string[] {
  const ids: string[] = [];
  visit(doc, {
    Pair(_, pair) {
      if (!isPair(pair) || scalarText(pair.key) !== 'target') return;
      const target = deref(doc, pair.value).node;
      const id = isMap(target) ? scalarText(getValue(target, 'anchor')) : undefined;
      if (id !== undefined) ids.push(id);
    },
  });
  return (name) => ids.filter((id) => name !== '' && id.split('.').includes(name));
}

/** Name (and `primary` with a geometry) of an entity or a template. */
function entitySection(doc: Document, node: YAMLMap, kind: 'entity' | 'template'): FormSection {
  const { name, primary } = ENTITY;
  // `primary` is required with a geometry and forbidden otherwise (D3).
  const schema: ParamSchema = {
    ...(name ? { name } : {}),
    ...(primary && getValue(node, 'geometry') !== undefined
      ? { primary: { ...primary, required: true } }
      : {}),
  };
  return {
    title: kind,
    spec: 'entity',
    base: node,
    prefix: [],
    schema,
    taken: { name: siblingNames(doc, node) },
    references: referencesTo(doc),
  };
}

/** An anchor: its name and its position, or the hyperbol's image focal it stands for. */
function anchorSections(doc: Document, node: YAMLMap): FormSection[] {
  const focals = getValue(node, 'hyperboloid_image_focals') !== undefined;
  const { name, position } = ANCHOR;
  if (!name || !position) return [];
  const anchor: FormSection = {
    title: 'anchor',
    spec: 'anchors',
    base: node,
    prefix: [],
    // Exactly one position descriptor: here `position`, which then cannot go.
    schema: focals
      ? { name }
      : { name, position: { ...position, required: true, missingText: POSITION_MISSING } },
    taken: { name: siblingNames(doc, node) },
    references: referencesTo(doc),
  };
  if (!focals) return [anchor];
  return [
    anchor,
    {
      title: 'hyperboloid_image_focals',
      spec: 'anchors',
      base: node,
      prefix: ['hyperboloid_image_focals'],
      schema: FOCALS,
    },
  ];
}

/**
 * The entity holding the pivot and its key. From the selection's outline id
 * (`…/entity/x_pivot`), since a pivot shared through an alias has several
 * holders, each with its own key (review #52); without an id, the first
 * holder of `node` in the document.
 */
function pivotOwner(
  doc: Document,
  node: YAMLMap,
  id?: string,
): { entity: YAMLMap; kind: PivotKind } | undefined {
  if (id !== undefined) {
    const segments = id.split('/');
    const key = segments.pop();
    const entity = locate(doc, segments.join('/'))?.node;
    if ((key === 'x_pivot' || key === 'zx_pivot') && isMap(entity)) return { entity, kind: key };
    return undefined;
  }
  let found: { entity: YAMLMap; kind: PivotKind } | undefined;
  visit(doc, {
    Pair(_, pair, path) {
      const key = scalarText(pair.key);
      if (key !== 'x_pivot' && key !== 'zx_pivot') return undefined;
      const parent = path[path.length - 1];
      if (!isMap(parent) || deref(doc, pair.value).node !== node) return undefined;
      found = { entity: parent, kind: key };
      return visit.BREAK;
    },
  });
  return found;
}

/** The anchor of the top-level sun, which a `sun` target must alias (spec: #pivots). */
function sunAnchor(doc: Document): string | undefined {
  const root = doc.contents;
  if (!isSeq(root)) return undefined;
  for (const item of root.items) {
    const sun = isMap(item) ? getValue(item, 'sun') : undefined;
    if (isMap(sun) && sun.anchor) return sun.anchor;
  }
  return undefined;
}

/**
 * A pivot (spec: solstice-format.md#pivots): its kind and parameters, then
 * its target. Both sections start from the entity, so that the kind switch
 * renames the entity's key. A new target starts empty (`""`), reported
 * until filled in; a `sun` target is an alias to the top-level sun, offered
 * only when that sun has an anchor.
 */
function pivotSections(doc: Document, node: YAMLMap, id?: string): FormSection[] {
  const owner = pivotOwner(doc, node, id);
  if (!owner) return [];
  const { entity, kind } = owner;
  const pivot: FormSection = {
    title: kind,
    spec: 'pivots',
    base: entity,
    prefix: [kind],
    schema: editable(PIVOT_SCHEMAS[kind]),
    choice: {
      label: 'pivot',
      path: [],
      current: kind,
      options: Object.keys(PIVOT_SCHEMAS),
      // The keys both kinds define: `target`, `ref_point`.
      carry: (from, to) =>
        from in PIVOT_SCHEMAS && to in PIVOT_SCHEMAS
          ? Object.keys(PIVOT_SCHEMAS[from as PivotKind]).filter(
              (k) => k in PIVOT_SCHEMAS[to as PivotKind],
            )
          : [],
      empty: () => '{}',
    },
  };
  // A missing `target` (required) gets the selector too: choosing a kind adds it.
  const raw = getValue(node, 'target');
  const target = deref(doc, raw).node;
  if (raw !== undefined && !isMap(target)) return [pivot];
  const current = isMap(target) ? keysOf(target).find((k) => k in TARGET) : undefined;
  const sun = sunAnchor(doc);
  const options = Object.keys(TARGET).filter((k) => k !== 'sun' || sun || current === 'sun');
  const spec = current ? TARGET[current] : undefined;
  return [
    pivot,
    {
      title: 'target',
      spec: 'pivots',
      base: entity,
      prefix: [kind, 'target'],
      schema:
        spec && spec.type !== 'external'
          ? { [current as string]: { ...spec, required: true } }
          : {},
      choice: {
        label: 'target',
        path: [kind, 'target'],
        ...(current
          ? { current }
          : {
              none: '(none)',
              missing: target
                ? 'one of anchor, direction, position or sun is required'
                : 'missing required parameter `target`',
            }),
        options,
        carry: () => [],
        empty: (k) => (k === 'sun' && sun ? `*${sun}` : '""'),
      },
    },
  ];
}

/** Sections for a node of `kind` whose Document node is `node`. */
export function formSections(
  kind: OutlineKind,
  node: unknown,
  doc: Document,
  /** The selection's outline id: which holder of a shared node is meant. */
  id?: string,
): FormSection[] {
  if (kind === 'spectrum') return spectrumSections(node, doc);
  if (!isMap(node)) return [];
  if (kind === 'sun') {
    // spec: solstice-format.md#sun — the shape present, if any, gets its own section.
    const shape = keysOf(node).find(isSunShape);
    const choice: KindChoice = {
      label: 'shape',
      path: [],
      ...(shape ? { current: shape } : {}),
      options: Object.keys(SUN_SHAPES),
      none: 'none (point source)',
      // Each shape has its own parameter: nothing is kept.
      carry: () => [],
      empty: () => '{}',
    };
    return [
      { title: 'sun', spec: 'sun', base: node, prefix: [], schema: SUN },
      shape
        ? {
            title: `sun ${shape}`,
            spec: 'sun',
            base: node,
            prefix: [shape],
            schema: SUN_SHAPES[shape],
            choice,
          }
        : { title: 'sun shape', spec: 'sun', base: node, prefix: ['(shape)'], schema: {}, choice },
    ];
  }
  if (kind === 'material') return materialSections(doc, node, [], node);
  if (kind === 'atmosphere') {
    return [
      { title: 'atmosphere', spec: 'atmosphere', base: node, prefix: [], schema: ATMOSPHERE },
    ];
  }
  if (kind === 'medium') {
    return [{ title: 'medium', spec: 'medium', base: node, prefix: [], schema: MEDIUM }];
  }
  const transform: FormSection = {
    title: 'Transform',
    spec: 'transform',
    base: node,
    prefix: ['transform'],
    schema: TRANSFORM,
  };
  if (kind === 'entity' || kind === 'template') return [entitySection(doc, node, kind), transform];
  if (kind === 'anchor') return anchorSections(doc, node);
  if (kind === 'pivot') return pivotSections(doc, node, id);
  if (kind !== 'object') return [];
  const shape = keysOf(node).find((k) => (SHAPE_KEYS as readonly string[]).includes(k));
  const sections: FormSection[] = [];
  const choice: KindChoice = {
    label: 'shape',
    path: [],
    ...(shape ? { current: shape } : { none: '(none)', missing: 'missing shape' }),
    options: SHAPE_KEYS,
    // A polyclip list is the same on every quadric (spec: #clip); the rest differs.
    carry: (from, to) => (hasClip(from) && hasClip(to) ? ['clip'] : []),
    empty: () => '{}',
  };
  if (!shape) {
    sections.push({
      title: 'shape',
      spec: 'shapes',
      base: node,
      prefix: ['(shape)'],
      schema: {},
      choice,
    });
  }
  if (shape && isSupportedShape(shape)) {
    const clip = (SHAPE_SCHEMAS[shape] as ParamSchema).clip;
    sections.push({
      title: shape,
      spec: shape,
      base: node,
      prefix: [shape],
      schema: editable(SHAPE_SCHEMAS[shape]),
      choice,
      ...(clip ? { clip: { path: [shape, 'clip'], required: clip.required === true } } : {}),
    });
    if (shape === 'hyperbol') {
      sections.push({
        title: 'hyperbol focals',
        spec: 'hyperbol',
        base: node,
        prefix: [shape, 'focals'],
        schema: FOCALS,
      });
    }
  }
  const material = getValue(node, 'material');
  // spec: solstice-format.md#geometry — an object is a shape and a material.
  sections.push({
    title: 'material',
    spec: 'material',
    base: node,
    prefix: ['(material)'],
    schema: {},
    reference: {
      path: ['material'],
      kind: 'material',
      create: Object.keys(MATERIAL_SCHEMAS).map((k) => ({
        label: k,
        value: `{${k}: ${emptyDescriptor(k)}}`,
      })),
    },
  });
  if (material !== undefined) sections.push(...materialSections(doc, node, ['material'], material));
  // spec: solstice-format.md#transform — object transform, relative to the entity.
  sections.push({ ...transform, title: 'Object transform' });
  return sections;
}
