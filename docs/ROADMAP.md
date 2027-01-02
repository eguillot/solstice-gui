# Roadmap

Tick a box in the same PR that delivers it.

## M0 — Foundations
- [x] Format reference verified against the Solstice sources (`docs/solstice-format.md`)
- [x] Architecture, ADRs, open questions
- [x] Agent guide (`AGENTS.md`) and skills
- [x] Tooling: Vite, TypeScript strict, ESLint, Prettier, Vitest
- [x] CI (lint, typecheck, test, build)
- [x] GitHub Pages deployment after a green CI on `main`
- [x] Built-in example loadable from the toolbar
- [x] Examples and fixtures (valid + invalid)
- [x] Open a YAML file (picker + drag & drop), parse as YAML 1.1
- [x] Outline tree: sun, atmosphere, entities (recursive), templates, geometries, materials, media, spectra; aliases flagged
- [x] Raw properties panel for the selected node
- [x] Empty 3D view (Z-up grid, axes, orbit camera)
- [x] Export: byte-for-byte identical output, tested

## M1 — Simple shapes
- [x] `geometry/transform.ts` (Solstice convention, from the code) + tests
- [x] Confirm the transform convention with a Solstice run (OPEN_QUESTIONS Q1)
- [x] cuboid, cylinder, sphere meshers — ports of Star-3DUT (Q2 closed)
- [x] Declarative schema for their parameters, with diagnostics and spec links
- [x] STL loader (ASCII + binary), relative paths resolved from a run folder standing for Solstice's CWD (Q5)
- [x] Entity hierarchy and object transforms in the scene; template instances
- [x] Colours by material type; front/back visualisation ("Tint back faces")
- [x] Selection tree ⇄ 3D
- [x] Playwright smoke test (ADR 0004)

## M2 — Clipped surfaces
- [x] 2D clip engine (AND/SUB, circles, polygons) + area tests — port of the solver's sheet clipping (ADR 0005)
- [x] Grid-refined triangulation lifted onto quadrics (solver's grid and automatic slices)
- [x] plane, parabol, parabolic-cylinder, hyperbol
- [x] hemisphere (Star-3DUT disc sheet)
- [x] Anchors displayed and selectable

## M3 — Editing
- [x] Declarative schema → validated forms (Properties tab): entity and
      object transforms, cuboid, cylinder, sphere, stl path, quadric
      `slices`, hyperbol `focals`; validated as typed with the schema bounds
      and spec links; each keystroke is a text patch of the changed scalar (a
      missing key is inserted in the local style), one undo step per field;
      read-only through an alias until the alias policy; a click on the
      selected tree node shows it again in the YAML pane
- [x] Sun and material forms: `dni` and the sun shape's parameter
      (pillbox, gaussian, buie); material descriptors on top-level materials
      and on objects (`front`/`back` sections), `reflectivity`,
      `slope_error`, `microfacet` (a list), `thickness`; a spectrum where a
      real may stand gets the spectrum form (below); shared materials follow the alias policy
- [x] Spectrum form (review #36): a wavelength/data table; paste from a
      spreadsheet (tab, `;` or `,` separators, decimal comma, header row) and
      import a CSV/TXT/DAT file, as one undo step; a read-only SVG preview
      with the use's bounds; checks at import (bounds, wavelength > 0, no
      duplicate, a µm/nm hint); one `- {wavelength, data}` line per point in
      the local style; alias policy for shared spectra; copy as TSV. On the
      sun's `spectrum`, top-level spectra, media, the atmosphere and wherever
      a material real may be a spectrum (a button turns the real into one)
- [x] Switching a material between single- and double-sided: the
      descriptor written as both sides (same meaning, spec: #material), or
      one side kept; an anchor is never copied nor dropped
- [x] Names and anchors: an entity's or template's `name` (and `primary`
      with a geometry), an anchor's `name` and `position` or its
      `hyperboloid_image_focals`. A name is checked as the parser reads it
      (no `.`, space or tab; `self` reserved for entities) and against its
      siblings' names before it is written; the pivot targets that mention it
      are listed, as a rename does not update them
- [x] Pivot form: `x_pivot` ↔ `zx_pivot` (keeping `target` and
      `ref_point`), `ref_point`, `spacing`; the target's kind (anchor,
      direction, position, sun) and value. A new target starts empty and is
      reported until filled in; a `sun` target is written as an alias to the
      top-level sun, offered only when that sun has an anchor
- [x] Clip form: a shape's polyclips in order, each with its operation,
      its contour (`circle` parameters, or a `vertices` x/y table); add an
      `AND` or `SUB` polyclip, move it up or down, remove it (the only one
      stays where `clip` is required; a hemisphere's clip can go). A new
      polyclip or contour starts empty and is reported until filled in
- [x] Normal map form: each descriptor but `virtual` gets an optional
      `normal_map` section; typing a path adds `normal_map: {path: …}`, a
      button removes it whole. The validator now checks its content (a
      mapping with `path` only) and warns on a mesh shape (media and the
      atmosphere have their forms since the spectrum form)
- [x] Switching a sun shape (or none) or a material descriptor, keeping the
      parameters both kinds define; removing an optional key (back to its
      default). Nothing is invented: a new kind starts empty and its required
      parameters are reported until filled in; text holding an anchor is
      never dropped
- [x] Validate sun and material parameters in the diagnostics: exactly one
      `sun`, its `dni`, at most one shape and its bound; one descriptor or
      `front` and `back`, each with its parameters, media and keys; a
      material on every object. A shared material is reported once
- [x] Text patches and one undo/redo history in the store (ADR 0007); Undo/Redo controls come with the YAML pane
- [x] Synchronised YAML editor (CodeMirror 6, ADR 0007): YAML tab next to
      Properties; typing re-derives the tree, properties, 3D and diagnostics;
      lint marks in place; cursor ⇄ selection; Undo/Redo in the toolbar and
      keys; edited marker (Export counts as a save), confirmation before
      discarding, warning on leave
- [x] Read numeric parameters from the scalar text as Solstice does
      (`strtod`/`strtol`, Q13; `src/yaml/numbers.ts`): `slices: 017` is 17,
      `0x1.8p1` is 3, quoted numbers count, `1_000` and `16.0` for an integer
      are errors; `inf` rejected like Solstice, `nan` too (stricter, Q14)
- [x] Shared alias policy: a node or a field reached through `*alias` is
      read-only until the user chooses, per selection, **Edit all usages**
      (the form patches the anchored text; a note lists the anchors and
      their usages) or **Copy here** (the alias becomes a copy of the
      anchored text, without anchors, re-indented; a flow collection holding
      it, as in `children: [*tpl]`, is rewritten in block style when safe,
      otherwise the copy is refused with the reason, as it is when an alias
      inside the copy would name an anchor redefined in between)
- [x] Full diagnostics with source positions and spec links
  - [x] Structure: top-level items (single key, known kind, one sun, at most
        one atmosphere); entities (keys with D4 hints, name rules, unique
        sibling names, one payload, `primary` iff geometry, pivot under a
        pivot); pivots (target, `spacing`, `ref_point`); objects (one shape,
        material, transform, no other key); top-level geometries; unused
        templates as warnings; each problem reported once
  - [x] Contents: spectrum lists (`{wavelength, data}`, data bounded by
        their use), `<mtl-data>` lists, media, the atmosphere, top-level
        media and unused top-level spectra (warnings). Anchor identifiers of
        pivot targets are resolved with the pivot solver (M4) ✅

## M4 — Sun and pivots
- [x] Azimuth/elevation control (`solstice -D` convention): in the 3D view
      options, typed or slid, bounded as `solstice -D` bounds them; an
      arrow shows the direction of propagation; the option to pass is
      shown, since the file does not hold it
- [x] `x_pivot` / `zx_pivot` solver for anchor, position, direction, sun targets
      (with a diagnostic for an anchor identifier that resolves to nothing):
      a port of solstice-anim's solver; anchors resolved as the parser does
      (`self.`, entities above), the load-time and `-D` failures reported;
      the host page sets the direction (`sun`, `setSun`, `onSunChange`)
- [x] Normals, targets and reflected rays visualisation: for each oriented
      pivot, the sunlight at its `ref_point`, the normal, the reflected ray
      and the target point

## M5 — Comfort
- [x] Project folder (YAML + STL + PPM)
  - [x] Open a folder with its button or by dropping it; add the missing files
        to a scene opened alone; check the PPM files as Solstice reads them;
        choose an STL or PPM among the opened files
  - [x] Save the open scene to its file, and read the folder again on request
        (Chrome and Edge only, ADR 0008)
  - Not planned here: a project zip, and projects kept in the browser.
    solstice-web has both (its ADRs 0010 and 0011) and owns the project once
    it embeds the editor (ADR 0006)
- [x] Duplicate and delete entities, templates and instances
- [x] Add an entity, instantiate a template
- [x] Add a geometry to an entity; add, duplicate and delete its objects; choose
      their shape and material
- [x] Add, duplicate and delete a top-level material, spectrum or medium; choose
      the media of a dielectric and a spectrum of the file
- [x] Rename an anchor (`&name`) with all its aliases
- [x] Day and night themes, following the system or chosen; set by the host when
      embedded
- [x] Fly mode in the 3D view, by default, beside Orbit, with a joystick on the view and a home button
      ([#117](https://github.com/eguillot/solstice-gui/issues/117))
- [x] Without WebGL 2, or when the 3D view fails: a message in its place, the rest
      of the editor goes on ([#122](https://github.com/eguillot/solstice-gui/issues/122))
- [x] A waiting wheel when loading takes more than 1 second
      ([#119](https://github.com/eguillot/solstice-gui/issues/119))
- [ ] Distance measurement, screenshots
- [ ] Report the upstream findings to Méso-Star (D10, D11, hemisphere disc
      return code — see OPEN_QUESTIONS)
- [x] Large scenes: draw the 3D view on demand, share the mesh of identical
      objects, keep the user's camera on an edit
- [ ] Large heliostat fields: measures, plan and targets in
      [#92](https://github.com/eguillot/solstice-gui/issues/92)
  - [x] Faster loading: one cut sheet for the mirrors that differ only by
        their focal length, anchors looked up by name
  - [x] Grouped drawing: opaque objects in a few draw calls (ADR 0009)
  - [x] Faster edits: a pause in typing, only the changed objects drawn again,
        only the visible lines of the tree
  - [x] Heliostat states (standby, disabled: ADR 0010): the text changes, and the
        original back
  - [x] Heliostat states in the interface: one heliostat or all of them, from the
        properties; a color per state in the 3D view; duplicate and delete take
        the state along
  - [x] Heliostat states: several heliostats selected at once, in the tree or the
        3D view, one by one, in a rectangle or in a lasso
  - [ ] Heliostat states: the calls for a host page
  - [ ] Anchor markers, and a mode for very large fields

## Phones and tablets (cross-cutting)
The UI must work on a smartphone (reference: iPhone 16 Pro) and a tablet, not
only on laptop and desktop screens.
- [x] Focus mode: hide the text panes (tree, properties/YAML) or the 3D view
      entirely, to give the whole screen to the other (Text / Both / 3D; a
      compact app has Text / 3D only). Layout follows the app's container,
      not the window
- [x] 3D view on a phone: overlays and the diagnostics list must not cover
      the scene (compact: diagnostics folded to a one-line summary, view
      options folded to a button). On its side, the view's controls go to the
      bar at the bottom (`controlsInBar` in `ui/layout.ts`)
- [ ] Touch: gestures in the 3D view, tap to select, controls sized for
      fingers. Done: 44 px controls on touch screens, tap to select in the
      tree; one and two fingers in the 3D view (Fly: `scene/flyControls.ts`,
      Orbit: OrbitControls) and tap to select, still to try on a real iPhone and iPad: the e2e
      phone and tablet projects run Chromium with device metrics, so Safari
      (`100dvh`, `<details>` styling, `env(safe-area-inset-bottom)`, touch
      events) is not covered
- [x] Playwright smoke test on phone and tablet viewports (iPhone 16 Pro,
      iPad (gen 7), with Chromium's device emulation)

## Embedding in solstice-web (cross-cutting, ADR 0006)
See [`EMBEDDING.md`](EMBEDDING.md).
- [x] Embedding constraints and proposed API (ADR 0006, `docs/EMBEDDING.md`)
- [x] One store per instance (React context), no module-level state — before M3
- [x] CSS scoped under `.solstice-gui`, theme through `--sg-*` properties — before M3
- [x] Spec link URL as an option (`specUrl`), with the opt-in unsaved-edits
      guard (`guardUnsaved`): `src/app/options.ts`
- [x] `mount(element, options) → handle` entry point; the standalone app uses it
      (`src/app/mount.tsx`)
- [x] `panes` option: hide the tree, properties, 3D view or YAML editor (`src/ui/layout.ts`)
- [x] Library build (ES module + `.d.ts`), lazy 3D chunk resolved from `import.meta.url`
      (`npm run build:lib`, checked by `scripts/check-lib.mjs`; default spec link
      pinned to the build's commit)
- [x] Host page e2e test: two instances, foreign stylesheet (`e2e/host.spec.ts`,
      library build served under a sub-path)
- [x] Releases: version tag → GitHub release with the library archive and its
      SHA-256 (`.github/workflows/release.yml`, `scripts/pack-lib.sh`); cut
      from the Actions tab, notes from `CHANGELOG.md` (skill `release`)
- [x] Ready for solstice-web's integration (its ADR 0012): the release archive
      installs as a package; embedded, no name, no _Run from_ when the host
      states the run folder, no layout switch where the panes fit side by side;
      demo scenes left out of the library
- [x] Solver errors: a call that selects the node at a place of the text
      (`selectAt`), another that lists the host's messages (`setDiagnostics`)
- [ ] A call that applies the host's text as an edit (`setYaml` drops the undo
      history)

## UX audit 2026-12-16 (cross-cutting)
A user's notes (the owner's), in
[`audits/2026-12-16-ux-audit.md`](audits/2026-12-16-ux-audit.md).
- [x] AUD-01 (#55): units next to values (W/m², °, µm); "scene unit
      (usually m)" for lengths
- [x] AUD-02 (#56): a missing or invalid required parameter marked on its
      field, with its diagnostic's message
- [x] AUD-05 (#57): names and anchors first in the tree, the kind as a detail
- [x] AUD-03 (#58): help text per parameter from the manual pages,
      starting with `slope_error`; the "spectrum" button of `<mtl-data>`
      renamed "per wavelength"
- [x] AUD-04 (#59): stepping numeric fields (keys, wheel, touch), coarse
      and fine
- [x] Find a node by name above the tree (#92)
- [x] Draw only the lines of the tree in view (#92)
- [x] Typing in a large scene waits for a pause, or for Enter in a field (#92)
- [x] AUD-06 (#60): "Group by kind" option for the tree (default: YAML order)
- [x] AUD-07 (#61): expand / collapse all, and the instances (collapsed
      by default)
- [x] AUD-08 (#62): double-click an alias to select its definition
- [x] AUD-09 (#63): examples by PROMES-CNRS (MicroSol'R first), from
      labex-solstice.fr

## Carried over

Optional review points waiting for the next change to a file. Each names
its source PR. Remove an entry when it lands (skill `pr-author`,
_Optional points_).

- `.claude/skills/ux-audit/SKILL.md` (#41): name where the throwaway
  Playwright script goes: the scratchpad, outside the repository (at the
  root, ESLint and Prettier would pick it up).
- `.claude/skills/ux-audit/SKILL.md` (#41): drop the bare "UX" trigger from
  the description; "audit UX" and "audit ergonomie" are enough.
- `.claude/skills/audit/SKILL.md` (#41): _Publishing_ step 1, "before
  creating anything else on GitHub (milestone, issues)", since the report
  PR itself is opened first.
- `src/app/store.ts`, `src/ui/Toolbar.tsx` (#79): when the first scene of a
  folder cannot be read, show the next one, or keep the open project whole;
  say so when an unreadable scene is chosen in the menu; Save's tooltip
  says "not opened from a folder" for a scene whose file was deleted since.
- `.github/workflows/release.yml` (#47): make `publish` idempotent: delete
  a draft release `vX.Y.Z` left by a failed run before `gh release
  create`, so "Re-run failed jobs" needs no manual cleanup.

## Later
- [x] Third-party licence notices of the bundled packages (three.js, React,
      CodeMirror…) shipped with the build (`THIRD_PARTY_LICENSES.txt`)
- [ ] Compare with `solstice -g` OBJ dumps
- [ ] Display simulation outputs (`solstice-output(5)`)
- [ ] Installable PWA
- [ ] Display metadata in coded YAML comments (colours of objects and
      faces, notes or versions, selection groups of instances): uses and
      syntax to refine, then an ADR (UX audit 2026-12-16, _Ideas_)
- [ ] For solstice-web (or a module embedded there): a piloting simulator,
      heliostats selected by group or one by one to point at the sun or
      not, sliders to move and orient objects (UX audit 2026-12-16,
      _Ideas_)
