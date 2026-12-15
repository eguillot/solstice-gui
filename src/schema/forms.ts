import { isMap, isSeq, type Document, type YAMLMap } from 'yaml';
import type { OutlineKind } from '../model/outline';
import { SHAPE_KEYS } from '../model/outline';
import { deref, getValue, keysOf } from '../yaml/nodes';
import { carriedKeys, emptyDescriptor, isMaterialKind, MATERIAL_SCHEMAS } from './material';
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
  /** Parameters edited here (structured ones such as clips are left out). */
  schema: ParamSchema;
  /** The kind of the section's node, when the form can switch it. */
  choice?: KindChoice;
  /** A material's sides, switched on its first section: the material mapping's path. */
  sides?: string[];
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
  /** Keys of the old value kept by a switch. */
  carry: (from: string, to: string) => string[];
  /** Value of a new kind. */
  empty: (kind: string) => string;
}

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

/** Sections for a node of `kind` whose Document node is `node`. */
export function formSections(kind: OutlineKind, node: unknown, doc: Document): FormSection[] {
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
  if (kind === 'entity' || kind === 'template') return [transform];
  if (kind !== 'object') return [];
  const shape = keysOf(node).find((k) => (SHAPE_KEYS as readonly string[]).includes(k));
  const sections: FormSection[] = [];
  if (shape && isSupportedShape(shape)) {
    sections.push({
      title: shape,
      spec: shape,
      base: node,
      prefix: [shape],
      schema: editable(SHAPE_SCHEMAS[shape]),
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
  if (material !== undefined) sections.push(...materialSections(doc, node, ['material'], material));
  // spec: solstice-format.md#transform — object transform, relative to the entity.
  sections.push({ ...transform, title: 'Object transform' });
  return sections;
}
