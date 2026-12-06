---
name: yaml-roundtrip
description: Rules for any code that reads, edits or writes YAML (src/yaml, src/edit, export). Guarantees byte-for-byte export of unmodified files and minimal diffs on edits, with correct handling of anchors/aliases shared between several usages.
---

# YAML round-trip rules

**Invariant:** export(load(text)) === text, and an edit changes only the
edited span. See ADR 0002 and `docs/ARCHITECTURE.md#round-trip-strategy-see-adr-0002`.

## Do

- Parse with `parseDocument(text, { version: '1.1', keepSourceTokens: true })`.
- Keep the original `text` in the store; export returns it (after patches).
- Implement edits in `src/edit/` as commands that return a **text patch**
  `{ start, end, insert }` computed from node `range`s, then re-parse.
  Store the inverse patch for undo.
- Stringify replacement fragments in the **local style**: flow vs block,
  indentation of the parent, number formatting kept as close as possible
  (do not turn `1.0` into `1` unless the user changed the value).
- Before editing a node reached through an alias (`*name`):
  count usages with the alias index (`src/yaml/aliases.ts`), then
  - _edit for all_: patch the anchored node (`&name`),
  - _duplicate locally_: replace the alias text by a copy of the anchored
    node's text (without the `&name`), then patch the copy.
- Add/keep a fixture-based test: no-edit export equals input; edit diff is
  confined to the expected lines.

## Don't

- `doc.toJS()` then re-serialise; `doc.toString()` for export; js-yaml.
- Mutate the `Document` and stringify the whole thing.
- Normalise line endings, BOM, trailing newline or indentation.

## Check

```sh
npx vitest run tests/roundtrip.test.ts
```
