# Architecture

## Goals and constraints

- **100 % static** web app (GitHub Pages). Files never leave the user's machine.
- **Faithful YAML round trip**: an unmodified file exports byte for byte;
  an edit changes only the edited span (aliases, comments, order, quoting and
  flow style preserved everywhere else).
- **The Solstice spec is authoritative**: [`solstice-format.md`](solstice-format.md).

## Data flow

```mermaid
flowchart LR
  F[File / folder<br/>io/] -->|text| S[(Source text<br/>+ yaml Document)]
  S -->|derive| M[Typed model<br/>model/]
  M --> V[Validation<br/>schema/]
  M --> G[Meshers<br/>geometry/]
  G --> SC[three.js scene<br/>scene/]
  M --> UI[Tree / properties / diagnostics<br/>ui/]
  V --> UI
  SC --> UI
  UI -->|user intent| C[Commands<br/>edit/]
  C -->|text patch| S
  S -->|source text| E[Export / Save<br/>io/]
```

**Single source of truth = the source text and its parsed `yaml` Document.**
Everything else (model, diagnostics, meshes, three.js objects) is derived and
recomputed. Nothing writes back into the model.

## Round-trip strategy (see ADR 0002)

`yaml`'s `Document.toString()` is *not* byte-identical in general (it may
re-quote scalars, re-flow collections, re-indent and re-space comments). So:

1. **Read**: `parseDocument(text, { version: '1.1', keepSourceTokens: true })`.
   Every node carries `range = [start, valueEnd, nodeEnd]` offsets into the text.
2. **Export without edits**: return the original text (BOM and line endings included).
3. **Edit**: a command computes a minimal **text patch** — replace the
   source span of one scalar/collection with a freshly stringified fragment
   matching the local style (flow vs block, indentation) — then the text is
   re-parsed. Undo = inverse patch. Tests assert that the diff is limited to
   the edited span. Every source (forms, the YAML pane, a host's editor)
   records its patches in one history in the store (`src/edit/`, ADR 0007);
   the model, outline and STL entries are derived again from the new text.
4. `doc.toJS()` + re-serialisation is forbidden for export.

Shared nodes: a node reached through an alias (`*name`)
is read-only until the user chooses **Edit all usages** (patch the anchored
node; a note lists its usages) or **Copy here** (replace the alias with a copy
of the anchored text, then patch the copy).

## Modules

| Folder | Responsibility | Depends on |
|---|---|---|
| `src/io/` | Open file(s)/folder (picker, drag & drop, folders included), write a scene back and read the folder again where the browser allows it (`project.ts`, ADR 0008); resolve relative STL/PPM paths against a run folder standing for Solstice's CWD | — |
| `src/yaml/` | Parse (YAML 1.1), node lookup by path/offset, places of Solstice's messages to offsets (`position.ts`), alias index, numbers read from scalar text as Solstice does (`numbers.ts`), export | `yaml` |
| `src/model/` | Read-only views over the Document: `outline.ts` (tree of every item, with source ranges and alias info), `locate.ts` (outline id → Document node, aliases and shared anchors on the way) and `scene.ts` (instantiated entities with local transforms and validated shape params, anchors and pivots, anchor targets resolved). Both use the same ids. `pivots.ts` orients the pivots of a scene for a sun direction. `treeView.ts`: which nodes the tree shows open, and its groups by kind. `treeSearch.ts`: the nodes found by name, closed lines included. `treeRows.ts`: the lines of the tree, and which ones to draw | `yaml/`, `schema/`, `geometry/transform`, `geometry/pivot`, `geometry/sun` |
| `src/schema/` | Declarative parameter definitions (type, bounds, default, unit, help text, spec anchor) → validation + generated forms (`shapes.ts`, `transform.ts`, `sun.ts`, `material.ts`, `medium.ts`; `forms.ts`: sections per selected node, with the names a field may not take (siblings), the pivot targets naming it, an optional key the section stands for (`normal_map`) and a shape's polyclip list; `fields.ts`: typed-text checks; `steps.ts`: stepping a number; `spectrumTable.ts`: pasted/imported tables → rows, row checks, nm → µm, TSV) | `model/` |
| `src/geometry/` | Pure meshers per shape (params → positions/indices), 2D clip engine (`clip/`: polyclips, carved sheets on clipper2-ts, ADR 0005; D10 check on the solver grid when the display cap applies), transforms, the sun direction of `solstice -D` (`sun.ts`), pivot solver (`pivot.ts`, a port of solstice-anim: angles and pivot matrix). **No React, no three.js scene objects** (typed arrays only) | — |
| `src/scene/` | Build the three.js graph from the model: world matrices, opaque objects drawn in batches, material colours, selection highlight, heliostats that are off (`offStates.ts`), heliostats selected in a rectangle or a lasso (`ShapeSelect.tsx`: the gesture; `shape.ts`: those whose middle is seen in it), anchors; meshes cached by parameters, and one `BufferGeometry` per mesh, freed with its last user (template instances share both; keys hold only mesh inputs; least-recently-used, bounded by vertex count); the last cut sheets are kept too, since mirrors of different focal lengths share them; meshing diagnostics (D10 holes, display cap, with the clip's source range) reported back to the store in batches, dropped on unmount | `three`, `geometry/` |
| `src/edit/` | Text patches (`patch.ts`: apply, invert, minimal diff, offset mapping) and the undo/redo history (`history.ts`, merged typing steps) shared by every edit source (ADR 0007); form fields → patches (`params.ts`: changed scalars only, missing keys inserted in the local style; `shared` edits the anchored text for all usages); alias policy, local copy of an alias (`alias.ts`); structural edits (`structure.ts`: remove an optional key, switch a kind key keeping the shared pairs' text and the value's style, refusing to drop an anchor; a material's sides: one descriptor written as `front` and `back`, or one side kept); spectrum lists (`spectrum.ts`: one cell, or the whole list rewritten one `{wavelength, data}` item per point in the local style); polyclip lists (`clips.ts`: add, remove, swap polyclips in the list's style, refusing to move or drop an anchor; a `vertices` cell, or the whole list rewritten); entities (`entities.ts`: add an empty entity or one holding an instance, duplicate an entity or a template after itself with a free name or anchor, delete one, refusing to leave an alias without its anchor); objects of a geometry (`geometry.ts`: add, duplicate, delete); top-level materials, media and spectra (`shared.ts`: add one before what can use it, point a key to one), all on the list items of `lists.ts`; an anchor renamed with its aliases (`anchors.ts`); heliostats in standby, disabled or on (`heliostats.ts`; `fieldItems.ts` duplicates and deletes an entity with the states it holds), the original kept in comments (`stateBlocks.ts`, and `originals.ts` for the anchors they name; ADR 0010) | `yaml/`, `model/` (outline ids, sibling names, the scene), `geometry/` (rest position) |
| `src/ui/` | React components: outline tree, properties (`ParamForm.tsx`, which shows a field's error in the file with its diagnostic's message, from `paramError` in `schema/params.ts`; `SpectrumEditor.tsx`: table, paste/import, SVG preview; `VerticesTable.tsx`: a polyclip's x/y vertices), YAML pane (`YamlEditor.tsx`, CodeMirror 6 in a lazy chunk, a view of the store's text; `yamlSync.ts` maps its changes to patches and its cursor to a node, ADR 0007), heliostat states (`HeliostatPanel.tsx`, of the one selected, of several or of the whole field; the store keeps them as `OpenFile.field`, and those selected together as `group`, with `selection` null, followed through edits by `edit/group.ts`), sun direction control (`SunControl.tsx`, in the 3D view options; the arrow is drawn by `Viewport.tsx`), 3D view (`Viewport.tsx`: drawn on demand, so a change made outside React must call `invalidate`; the camera is framed on a load, always from the same direction, then only when the scene's extent changes and the user has not moved it, `scene/framing.ts`), toolbar (`examples.ts`: the scenes of _Load example_, one lazy chunk per file, passed by the standalone app only), diagnostics. Layout by the app's **own container size** (`layout.ts`: compact / medium / wide, focus text / both / 3D; in a low one, the controls of the 3D view go to the bottom bar, through a portal, `controlsInBar`), not the window, so the GUI also fits when embedded in a host page. Styles scoped to `.solstice-gui` with `sg-` classes and `--sg-*` theme properties (`app.css`); page rules only in `standalone.css` (ADR 0006) | everything above |
| `src/app/` | Composition root; Zustand store created per editor instance (`createAppStore`), given to components by `StoreProvider` and read with `useAppStore` (ADR 0006) | everything |

Dependency direction is strictly downward in this table; `geometry/` is a
leaf so meshers stay unit-testable in Node.

## State (Zustand)

```ts
{
  file: {
    path, name,                    // YAML path among the opened files
    yaml: { text, doc, diagnostics },
    outline, scene,                // derived again from the text on each load and edit
    pivots: { poses, aims, diagnostics }, // model/pivots.ts: pivot transforms for `sun`, recomputed by setSun
    assets: Map<path, Blob>,       // files opened with the scene (folder or multi-select)
    runDir,                        // folder standing for Solstice's working directory (Q5)
    stl: Map<ref, StlEntry>,       // read asynchronously, kept across edits
    images: Map<ref, ImageEntry>,  // normal maps (PPM), likewise
    meshDiagnostics,               // found while meshing, reported by the 3D view
  } | null,
  candidates: string[],            // YAML files available (folder with several scenes)
  selection: NodeId | null,        // id = usage path, e.g. "6/entity/children/0"
  history: { undo: Step[], redo: Step[] }, // text patches + inverses (ADR 0007), per file
  edited: Set<path>,               // files whose text differs from the one read or saved
  writable: Set<path>, canReload,  // what Save and Reload can do (ADR 0008)
  editCount, loadCount,            // tell an edit from a file being shown
  sun: { azimuth, elevation } | null, // the run's `solstice -D`, not in the file
}
```

## 3D scene

`src/scene/placement.ts` walks `scene.roots` and gives every object and anchor
its matrix in the world frame, `world = parent · entity · pivot · object`, the
pivot transform coming from `file.pivots.poses` (`model/pivots.ts` solves
every pivot, parents first, for the store's `sun`; none until it is set).
Meshes come from the pure meshers (`geometry/shapes/*`, `geometry/stl.ts`),
converted to flat-shaded `BufferGeometry`.

`SceneContent.tsx` then draws the opaque objects together: one three.js
`BatchedMesh` per pair of front and back materials (`batches.ts`, ADR 0009),
where each object has its own copy of its mesh, so that all are one draw for
the GPU. A heavy mesh repeated many times is an `InstancedMesh` instead.
Its material draws both sides at once and picks the back's look from
`gl_FrontFacing`, inverted because Solstice's front side is three.js's
`BackSide` ([format: front side](solstice-format.md#front-side-and-winding-for-the-viewer)).
Turning the pivots only writes matrices; selecting, one mark per object. An
object with a transparent or wireframe side is drawn alone, as two meshes.

Three lights: sky and ground, a fixed one from above, and one that follows the
camera, so that a surface seen from any side stands out from the background. A
mirror is drawn as a light surface, hardly metallic, since the scene has no
surroundings to reflect. None of this depends on the sun direction.

The camera has two modes (`Navigation.tsx`): Fly, by default (`flyControls.ts`,
ported from solstice-web for the same gestures), and Orbit (OrbitControls).
Both announce a move by the user, which ends the automatic framing. Fly asks
for an image at each gesture, and at each image while a key is held. Its speed
follows the distance to what is in sight (`sight.ts`), found by looking at every
object: at most a tenth of the time goes to it. The joystick
(`ui/FlyPad.tsx`) gives it moves to hold. Its keys act only when the view
has the focus, so a host page keeps its own.

All the colours are in `colors.ts`, one set for the night and one for the day.
Changing the theme (`app/theme.ts`, `theme` in the store) only sets values in
the materials: no shader or buffer is built again.

`PivotRays.tsx` draws the sunlight, normal, reflected ray and target of
`file.pivots.aims`, as one `LineSegments` per kind (`rays.ts` builds the
segments).

## Waiting for a load

What opens or reads files runs in `whileLoading` (`app/loading.ts`), which puts the
waiting wheel (`ui/LoadingWheel.tsx`) on the page and lets the browser draw it before
starting. Reading a large scene blocks the page, so nothing in JavaScript can show
or turn the wheel: its delay of 1 second and its turning are CSS animations of
`opacity` and `transform`, which browsers run apart from the page's code.

## When a pane fails

React removes the whole editor, and the text being edited, when a pane throws. So
`ui/PaneGuard.tsx`, an error boundary, stands around the 3D view, the properties and
the YAML editor: a message takes the place of the pane, until _Try again_, another
scene or, for the properties, another node. When the pane's own file does not arrive (`ui/loadPane.ts`), only reloading the
page helps, and the message says so.

Only the 3D view needs WebGL 2: without it, `ui/ViewGuard.tsx` does not even load the
view, hence three.js. When the browser takes the context back (a phone short of
memory), `Viewport.tsx` says so until it returns.

## Assets

STL and PPM paths are resolved by `io/assets.ts` the way Solstice
does, from its working directory (OPEN_QUESTIONS Q5). The browser has none,
so a *run folder* chosen in the toolbar ("Run from") stands for it; it
defaults to the YAML file's folder. No file-name fallback. STL files are
meshed; PPM normal maps are only checked, as Solstice reads them
(`geometry/ppm.ts`), not drawn. Files opened without a YAML are added next to
the open scene (`addAssets`). In Chrome and Edge, a folder picked or dropped
can be saved to and read again (`save`, `reload`; ADR 0008).

## Selection

One `NodeId` shared by the tree, the 3D view (via the clicked instance of a
batch, or `userData.nodeId` on anchor markers) and the YAML editor (via the
node's source range). Nodes reached through an alias keep a distinct id per usage path so a template instance can be selected
individually, while edits resolve to the anchored node. After an edit, the
selection follows its node by source range, not by id (`edit/selection.ts`,
ADR 0007).

## Coordinate system

Solstice is right-handed **Z-up**. The viewer keeps world = Solstice frame:
`camera.up = (0,0,1)`, grid in the XY plane, axes helper X red / Y green /
Z blue. No global rotation hack.

Transforms follow [solstice-format.md#transform](solstice-format.md#transform):
`p' = Rx·Ry·Rz·p + T`, confirmed by a Solstice dump (OPEN_QUESTIONS Q1, resolved).

## Diagnostics

`{ severity: 'error'|'warning'|'info', message, range: [start, end], spec?: anchor }`.
YAML syntax errors and warnings, then every schema rule, each linked to a
section of `solstice-format.md`. `model/scene.ts` collects them while it
builds the scene: the top-level items, each instantiated entity
(`readEntity`, `readPivot`, sibling names), its transforms, anchors and
objects, every top-level geometry, the sun (`readSun`), every top-level
or object material (`readMaterial`) and medium (`readMedium`), and the
atmosphere. `<mtl-data>` written as a list is read by `readParams` itself
(`readSpectrumList`), its data taking the bounds of the parameter; a
top-level spectrum is checked only when unused, as warnings, since its
bounds depend on where it is used. A template no alias refers to is
walked too, its errors turned into warnings (Solstice never parses it).
Objects and materials shared through aliases are checked once, and the
final list holds each diagnostic once.

## Testing

- **Vitest** for `yaml/`, `model/`, `schema/`, `geometry/`, `edit/` (Node).
- `tests/roundtrip.test.ts`: every fixture exports byte for byte.
- Mesher tests compare to analytic values (`verify-geometry` skill).
- Components (forms, tree, `mount`) in Vitest with jsdom, the 3D view mocked.
- Playwright in `e2e/`, on the production build, desktop, phone and tablet
  viewports, and the library in a host page (ADR 0004).

## Embedding

solstice-gui is also meant to run inside [solstice-web](https://github.com/eguillot/solstice-web)
as its scene editor (ADR 0006). Consequences for every layer: no
module-level state (one store per instance), CSS scoped under the editor's
root class, I/O through options and callbacks rather than owned buttons, and
UI-free `yaml/`, `schema/`, `model/`, `geometry/`. `mount()`
(`src/app/mount.tsx`) is the one entry point, the standalone app's too
(`src/main.tsx`): it creates the instance's store, renders `App` under an
`OptionsProvider` (spec URL, unsaved-edits guard, toolbar, examples, panes;
`src/app/options.ts`) and a `StoreProvider`, and turns store changes into the
host's callbacks. API and rules:
[`EMBEDDING.md`](EMBEDDING.md).
