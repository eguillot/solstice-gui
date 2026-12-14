import { isMap, type Document, type YAMLMap } from 'yaml';
import type { OutlineKind } from '../model/outline';
import { SHAPE_KEYS } from '../model/outline';
import { deref, getValue, keysOf } from '../yaml/nodes';
import { isMaterialKind, MATERIAL_SCHEMAS } from './material';
import type { ParamSchema } from './params';
import { FOCALS, isSupportedShape, SHAPE_SCHEMAS } from './shapes';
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
    const schema = MATERIAL_SCHEMAS[kind];
    if (Object.keys(schema).length === 0) continue; // virtual, dielectric: nothing scalar
    out.push({
      title: side ? `${side}: ${kind}` : kind,
      spec: 'material',
      base,
      prefix: [...prefix, ...(side ? [side] : []), kind],
      schema,
    });
  }
  return out;
}

/** Sections for a node of `kind` whose Document node is `node`. */
export function formSections(kind: OutlineKind, node: unknown, doc: Document): FormSection[] {
  if (!isMap(node)) return [];
  if (kind === 'sun') {
    // spec: solstice-format.md#sun — the shape present, if any, gets its own section.
    const shape = keysOf(node).find(isSunShape);
    const sections: FormSection[] = [
      { title: 'sun', spec: 'sun', base: node, prefix: [], schema: SUN },
    ];
    if (shape) {
      sections.push({
        title: `sun ${shape}`,
        spec: 'sun',
        base: node,
        prefix: [shape],
        schema: SUN_SHAPES[shape],
      });
    }
    return sections;
  }
  if (kind === 'material') return materialSections(doc, node, [], node);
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
