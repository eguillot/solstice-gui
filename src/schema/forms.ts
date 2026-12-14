import { isMap, type YAMLMap } from 'yaml';
import type { OutlineKind } from '../model/outline';
import { SHAPE_KEYS } from '../model/outline';
import { keysOf } from '../yaml/nodes';
import type { ParamSchema } from './params';
import { FOCALS, isSupportedShape, SHAPE_SCHEMAS } from './shapes';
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

/** Sections for a node of `kind` whose Document node is `node`. */
export function formSections(kind: OutlineKind, node: unknown): FormSection[] {
  if (!isMap(node)) return [];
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
  // spec: solstice-format.md#transform — object transform, relative to the entity.
  sections.push({ ...transform, title: 'Object transform' });
  return sections;
}
