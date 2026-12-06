import { parseAllDocuments, parseDocument, type Document, type YAMLError } from 'yaml';
import type { Diagnostic } from './types';

/**
 * Solstice uses libyaml, i.e. YAML 1.1 (spec: solstice-format.md#yaml-dialect).
 * `keepSourceTokens` keeps CST tokens on nodes for future text patches.
 */
export const PARSE_OPTIONS = {
  version: '1.1',
  keepSourceTokens: true,
  prettyErrors: true,
} as const;

export interface LoadedYaml {
  /** Original source text, exactly as read (BOM and line endings included). */
  readonly text: string;
  /** First YAML document of the stream. */
  readonly doc: Document.Parsed;
  /** YAML-level diagnostics (syntax errors and warnings). */
  readonly diagnostics: readonly Diagnostic[];
}

function toDiagnostic(e: YAMLError, severity: Diagnostic['severity']): Diagnostic {
  const d: Diagnostic = { severity, message: e.message.split('\n')[0] ?? e.code, range: e.pos };
  if (e.linePos) {
    d.line = e.linePos[0].line;
    d.col = e.linePos[0].col;
  }
  return d;
}

/** Parse a Solstice YAML file. Never throws on malformed input. */
export function loadYaml(text: string): LoadedYaml {
  const all = parseAllDocuments(text, PARSE_OPTIONS);
  const docs = Array.isArray(all) ? all : [];
  const doc = docs[0] ?? parseDocument(text, PARSE_OPTIONS);

  const diagnostics: Diagnostic[] = [
    ...doc.errors.map((e) => toDiagnostic(e, 'error')),
    ...doc.warnings.map((e) => toDiagnostic(e, 'warning')),
  ];
  if (docs.length > 1) {
    // TODO(verify): Q11 — does solstice read only the first document?
    diagnostics.push({
      severity: 'warning',
      message: `The file contains ${docs.length} YAML documents; only the first one is used.`,
    });
  }
  return { text, doc, diagnostics };
}

/**
 * Export the current YAML. Without edits this is the original text, byte for
 * byte (ADR 0002). Edits (M3) will be applied as text patches upstream of this.
 */
export function exportYaml(loaded: LoadedYaml): string {
  return loaded.text;
}
