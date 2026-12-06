# ADR 0002 — YAML source text and AST as the single source of truth

**Status:** accepted (2026-12)

## Context
Exports must be faithful: comments, anchors/aliases, key order, quoting and
flow style must survive. Re-serialising JS objects loses all of that.
`yaml`'s `Document.toString()` preserves comments and aliases but may still
reformat (quotes, flow collections, indentation, comment spacing), so it is
not byte-identical in general.

## Decision
- Keep the **original text** plus a `yaml` (eemeli) `Document` parsed with
  `version: '1.1'` (Solstice uses libyaml/YAML 1.1) and source ranges.
- Export without edits returns the original text.
- Edits are **minimal text patches** on node source ranges, followed by a
  re-parse. Undo/redo stores inverse patches.
- `toJS()` is only for read-only convenience, never for export.

## Consequences
- Byte-for-byte round trip is guaranteed for unmodified files and tested.
- Edit tests assert the diff is confined to the edited span.
- Fragment stringification must match local style (flow vs block, indent):
  more work in `src/yaml/`, isolated there.
- js-yaml is not used (no CST/ranges, no comment preservation).
