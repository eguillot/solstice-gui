import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument, type YAMLMap } from 'yaml';
import { readField, setField } from '../../src/edit/params';
import { applyPatches, diffPatch, invertPatches } from '../../src/edit/patch';
import { locate } from '../../src/model/locate';
import { buildOutline, type OutlineNode } from '../../src/model/outline';
import { arity, checkComponent } from '../../src/schema/fields';
import { formSections } from '../../src/schema/forms';
import type { ParamSpec } from '../../src/schema/params';
import { loadYaml, PARSE_OPTIONS } from '../../src/yaml/load';
import { getValue, nodeRange } from '../../src/yaml/nodes';
import { LARGE_SCENE_TIMEOUT, maxCases, yamlFiles } from '../helpers';

/**
 * ADR 0002 over every fixture and example: each form field with a value is
 * set to another valid value. Only that value's text changes, the file
 * parses as before, the form reads the new value back, and undo restores
 * the file byte for byte.
 */

const read = (path: string) =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(readFileSync(path));

function* nodes(list: readonly OutlineNode[]): Generator<OutlineNode> {
  for (const n of list) {
    yield n;
    yield* nodes(n.children);
  }
}

/** Another valid text for one component, or undefined when none is found. */
function another(spec: ParamSpec, text: string): string | undefined {
  if (spec.type === 'string') return `${text.trim()}_2`;
  if (spec.type === 'enum') return spec.values?.find((v) => v !== text.trim());
  const v = Number(text);
  const candidates =
    spec.type === 'int' ? [v + 1, v - 1, v + 2] : [v + 0.25, v * 0.5, v - 0.25, v * 2 + 1];
  return candidates.map(String).find((t) => checkComponent(spec, t) === undefined);
}

/** YAML diagnostics without their position, which an edit before them moves. */
const kinds = (text: string) =>
  loadYaml(text).diagnostics.map((d) => [
    d.severity,
    d.message.replace(/ at line \d+, column \d+/, ''),
  ]);

/** The value at `path` under a section's base (a pivot's base is its entity, not the node). */
function valueNode(base: YAMLMap, path: readonly string[]): unknown {
  let node: unknown = base;
  for (const key of path) node = getValue(node as never, key);
  return node;
}

describe('form fields over every fixture and example', () => {
  it.each(yamlFiles().map((p) => [basename(p), p]))(
    '%s',
    (_, file) => {
      const text = read(file);
      const doc = parseDocument(text, PARSE_OPTIONS);
      let edited = 0;
      // A large scene repeats the same fields: each one once, up to a number of edits.
      const max = maxCases(text);
      const tried = new Set<string>();
      for (const node of nodes(buildOutline(doc))) {
        if (edited >= max) break;
        const located = locate(doc, node.id);
        if (!located || located.viaAliases.length > 0) continue;
        for (const section of formSections(node.kind, located.node, doc, node.id)) {
          for (const [name, spec] of Object.entries(section.schema)) {
            const path = [...section.prefix, name];
            const state = readField(section.base, path, spec);
            if (state.kind !== 'value') continue;
            const field = `${node.kind} ${path.join('.')}`;
            if (edited >= max || (max < Infinity && tried.has(field))) continue;
            tried.add(field);
            const next = state.texts.map((t) => another(spec, t));
            if (next.some((t) => t === undefined) || next.length !== arity(spec)) continue;
            const texts = next as string[];

            const patches = setField(text, section.base, path, spec, texts);
            const after = applyPatches(text, patches);
            // Confined: the one changed span lies inside the value's old text.
            const range = nodeRange(valueNode(section.base, path));
            const diff = diffPatch(text, after);
            expect(range).toBeDefined();
            expect(diff).not.toBeNull();
            if (!range || !diff) continue;
            expect(diff.start).toBeGreaterThanOrEqual(range[0]);
            expect(diff.end).toBeLessThanOrEqual(range[1]);
            // Same YAML diagnostics, the new value read back, an exact undo.
            expect(kinds(after)).toEqual(kinds(text));
            const afterDoc = parseDocument(after, PARSE_OPTIONS);
            const again = locate(afterDoc, node.id);
            const sectionBase = again
              ? formSections(node.kind, again.node, afterDoc, node.id).find(
                  (s) => s.prefix.join('.') === section.prefix.join('.'),
                )?.base
              : undefined;
            expect(sectionBase).toBeDefined();
            if (!sectionBase) continue;
            expect(readField(sectionBase, path, spec)).toEqual({ kind: 'value', texts });
            expect(applyPatches(after, invertPatches(text, patches))).toBe(text);
            edited += 1;
          }
        }
      }
      // Most files have at least one editable field; the invalid ones may not.
      if (!/invalid/.test(file)) expect(edited).toBeGreaterThan(0);
    },
    LARGE_SCENE_TIMEOUT,
  );
});
