# src/edit

Text patches, the undo/redo history (ADR 0007) and the commands producing
patches. See the yaml-roundtrip skill.

- `patch.ts`: `Patch { start, end, insert }`, apply / invert / minimal diff / offset mapping.
- `history.ts`: steps of patches with their inverse; typing merges by `mergeKey`.
- `selection.ts`: follows the selected node across an edit by source range.
- `params.ts`: a form field (key path under a mapping) → patches: only the
  changed scalars are replaced; a missing key is inserted in the mapping's
  style (flow `, k: v` or a new block line at the key column, file line
  endings); a value reached through an alias is refused unless `shared` (the
  Document) is given: then the anchored text is edited, for every usage.
  A string is written so it reads back as itself where it stands (`scalar.ts`):
  its quotes are kept, and plain text is quoted when it would not read back,
  e.g. `room,v2.stl` in a flow mapping.
- `scalar.ts`: `plainReadsBack` (checked by parsing the text where it would
  stand) and `stringScalar` (the text in the replaced scalar's style).
- `alias.ts`: the other alias choice, a local copy: `*name` becomes the text
  of its anchored node, without anchors, re-indented (a flow collection
  holding it is rewritten in block style when safe).
- `entities.ts`: add an entity at the end of the file or of a `children` list,
  empty or holding an instance of a template defined before; duplicate an entity (next free name) or a template (next free
  anchor), without its other anchors; delete one, or an instance. Refused when
  an alias would lose its anchor or name another one.
- `geometry.ts`: add an object to a geometry (a shape without parameters),
  duplicate it, delete it (the last one takes the geometry and `primary`
  along).
- `shared.ts`: add an empty top-level material, medium or spectrum before
  the first item that can use it, and write the value of a key: `*alias` or
  a new descriptor.
- `anchors.ts`: rename an anchor `&name` with the aliases that refer to it.
- `heliostats.ts`: the heliostats of a file, and the patches that put them in
  standby, disable them or turn them on again (ADR 0010). Worked out on the
  file with every state undone.
- `stateBlocks.ts`: the comments that hold a state and the original lines:
  read, undo, write.
- `originals.ts`: where these original lines name an anchor, for a rename or
  a deletion.
- `lists.ts`: what they share: the span of a list item, the place of a new
  one, the anchors that an alias can name there or that a deletion would lose.

The store (`src/app/store.ts`) applies them: `edit`, `replaceText`, `undo`, `redo`.
