# src/edit

Text patches, the undo/redo history (ADR 0007) and the commands producing
patches. See the yaml-roundtrip skill.

- `patch.ts`: `Patch { start, end, insert }`, apply / invert / minimal diff / offset mapping.
- `history.ts`: steps of patches with their inverse; typing merges by `mergeKey`.
- `selection.ts`: follows the selected node across an edit by source range.
- `params.ts`: a form field (key path under a mapping) → patches: only the
  changed scalars are replaced; a missing key is inserted in the mapping's
  style (flow `, k: v` or a new block line at the key column, file line
  endings); a value reached through an alias is refused until the alias policy.
  A string is written so it reads back as itself where it stands (`scalar.ts`):
  its quotes are kept, and plain text is quoted when it would not read back,
  e.g. `room,v2.stl` in a flow mapping.
- `scalar.ts`: `plainReadsBack` (checked by parsing the text where it would
  stand) and `stringScalar` (the text in the replaced scalar's style).

The store (`src/app/store.ts`) applies them: `edit`, `replaceText`, `undo`, `redo`.
