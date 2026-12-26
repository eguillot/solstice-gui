# ADR 0007 — YAML text editor (CodeMirror 6) and one edit history

**Status:** accepted (2026-12)

## Context
M3 adds editing: validated forms, a YAML text pane synchronised with the
tree, the properties and the 3D view, and undo/redo. ADR 0002 makes the
source text the single source of truth: every edit is a text patch, never a
re-serialisation. Two questions follow:

1. **Which text editor?** solstice-web, which will embed solstice-gui
   (ADR 0006), already uses **CodeMirror 6** for its project files (its
   ADR 0009), with a chosen set of packages, a YAML grammar, lint and search.
2. **Who owns undo/redo?** Edits come from forms, from the text pane, and,
   embedded, from the host's own editor (`setYaml`). Each source keeping its
   own history would let "Undo" in one place silently undo or fight another.

## Decision

### Editor: CodeMirror 6
- The YAML pane uses CodeMirror 6 with **the same packages as solstice-web**:
  `@codemirror/state`, `view`, `commands`, `language`, `lang-yaml`, `lint`,
  `search` and `@lezer/highlight`. No `codemirror` meta-package and no
  autocompletion. Versions are kept on the same major as solstice-web's, so
  a host build can dedupe them.
- The pane is a **lazy chunk**, loaded when first shown, like the 3D view.
  The tree, the properties and the forms never wait for it.
- Its theme reads the `--sg-*` custom properties (ADR 0006), so a host theme
  restyles it too.
- The pane is optional (`panes.yaml`, ADR 0006). A host that keeps its own
  editor for the scene file hides it and syncs through `onChange` /
  `setYaml`.

Considered:
- **Monaco**: several MB, web workers, poor on phones.
- **Ace**: weaker mobile support, its own module system.
- **A `<textarea>`**: no highlighting, no diagnostics in place.

Being the same editor as the host matters most: one look and one set of
shortcuts across the two apps, and one copy of the code when the host
dedupes the packages.

### One history, of text patches, in the store
- `src/edit/patch.ts`:
  - a `Patch` is `{ start, end, insert }`, in UTF-16 offsets, like `yaml`
    ranges and CodeMirror positions;
  - `applyPatch`, `invertPatch`, `diffPatch` (the minimal single patch
    between two texts) and `mapOffset` are pure.
- `src/edit/history.ts`:
  - a step is the patches it applied plus their inverse;
  - steps with the same `mergeKey` less than 1 s apart merge, so typing a
    word is one undo step;
  - a new edit clears redo, and the step uncovered by an undo, or put back by
    a redo, never absorbs the next edit;
  - the history keeps at most 500 steps.
- The store (`edit`, `replaceText`, `undo`, `redo`, `history`) owns the
  history for every source:
  - **forms and commands** call `edit(patches)`;
  - **the YAML pane** turns each CodeMirror transaction into patches
    (`changes.iterChanges`). CodeMirror's own `history()` extension is not
    used, and Ctrl/Cmd+Z in the pane calls the store's `undo`;
  - **a host's editor** calls `setYaml(text)`, recorded through
    `replaceText` as the minimal patch;
  - **store to pane**: when the text changes from another source (form,
    undo), the pane receives the minimal patch as a transaction marked so
    that it is not recorded twice.
- Each edit derives everything again from the new text: parse, scene model,
  outline, diagnostics and STL resolution.
  - STL meshes already loaded for an unchanged reference are kept.
  - The selection follows its node (`src/edit/selection.ts`). Ids are usage
    paths, so an insertion above a node gives its id to another node.
    Instead, each node on the selected path is matched by its source range
    mapped through the patches. The selection is dropped if the node's text
    was edited away.
  - Measured with the per-document alias index (PR #18): a 1 000-instance
    field derives in about 100 ms, a typical scene in a few ms. This is fast
    enough to run on every keystroke for usual scenes; large fields may need
    a debounce in the pane, to be measured with the pane.
  - **Typing in a scene slow to read** (more than 50 ms the last time) waits
    for a pause of 0.5 s (#92; on Odeillo, 1.6 MB, a character took over a
    second to show). The text typed is in the history, in `currentText()` and
    in the unsaved mark at once; `file` (text, Document, model, outline) stays
    the scene before the typing, consistent with itself. Whatever needs the
    text reads it first (`settle`): save, export, another scene, a selection,
    leaving the pane, Enter in a field. Undo and redo apply to the text as typed. `onChange`
    reports the typing once, when it is read.
    A value typed in a form waits the same way (`writeTyped`), kept by its field
    until it is written, as its patches start from `file`; so do the pivots
    while the sun direction is typed or slid. A host's `setSun` turns them at once.
    Turning the pivots costs much less than reading, so it is timed apart.
    The user can force either way (`followTyping`): a time measured once may
    mislead, and some prefer to see the scene follow, or not.
- Text and history are kept **per file** while the files stay open, so
  switching scenes and back restores both. Opening files starts afresh.

## Consequences
- Bundle: CodeMirror adds about 125 kB gzipped, in its own lazy chunk (the
  figure solstice-web measured for the same packages; 126 kB measured here).
  The licence notices of bundled packages (CodeMirror, and already three.js
  and React) are not gathered in the build yet: ROADMAP item.
- Undo is the same everywhere: in the pane, in a form, or from the toolbar.
- A host keeping its own CodeMirror history alongside would have two undo
  stacks for the scene file. `EMBEDDING.md` asks the host to hide its editor
  for that file, or to route its undo to the handle.
- Selection sync (node ↔ cursor) uses the node ranges already in the
  outline. Diagnostics with a `range` become CodeMirror lint marks.
- New runtime dependencies (the CodeMirror packages) are added with the
  pane, under this ADR.
