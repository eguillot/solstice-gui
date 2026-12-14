# src/edit

Text patches and the undo/redo history (ADR 0007); commands producing
patches come with the forms (M3). See the yaml-roundtrip skill.

- `patch.ts`: `Patch { start, end, insert }`, apply / invert / minimal diff / offset mapping.
- `history.ts`: steps of patches with their inverse; typing merges by `mergeKey`.

The store (`src/app/store.ts`) applies them: `edit`, `replaceText`, `undo`, `redo`.
