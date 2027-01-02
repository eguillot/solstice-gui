# Changelog

All notable changes to this project. Format:
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[SemVer](https://semver.org/). Each section is the notes of its GitHub
release (`scripts/release-notes.sh`, skill `release`).

## [Unreleased]

### Added

- Heliostats on, in standby or disabled, one by one or all at once (#92): in the
  properties of a heliostat, or with nothing selected for the whole field. _Standby_
  follows the sun and aims at a point, or turned away from its direction; _Disabled_
  rests facing the direction you give. The file stays one that Solstice runs; the
  original lines are kept in it as comments, and come back as they were.
- Several heliostats selected at once, to change their state in one step: Ctrl, Cmd or
  Shift + click in the tree or the 3D view. The new button of the 3D view does it
  without a keyboard, and selects or takes out those in a rectangle or a lasso drawn
  with the left button or one finger; two fingers, the wheel and the right button
  still move the camera. Heliostats hidden behind others are selected too.
- 3D view: a color for the heliostats in standby and one for the disabled ones.

### Changed

- Phone on its side: the controls of the 3D view (_Home view_, the navigation menu
  and ⚙) are in the bar at the bottom, so that only the joystick is over the scene.

### Fixed

- In a host page with tall inputs on touch screens (solstice-web): the words of the
  options of the 3D view are beside their boxes again, no longer below them.

## [0.6.0] — 2027-01-01

Fly through the scene, with a joystick on a phone; three examples with known
results; and the editor, with your edits, stays when the 3D view cannot draw.

**Host pages**: no change to the API. The 3D view starts in Fly mode, and the
waiting wheel shows in the editor too. `mount()` now works without WebGL 2, so a
host that did not load the editor in that case can (`docs/EMBEDDING.md`).

### Added

- 3D view: a **Fly** mode to move through the scene, beside **Orbit**, which turns
  around a point. Drag or one finger looks around, the wheel or a pinch moves
  forward and back, a right drag or two fingers slide; after a click in the view,
  the keys W A S D or the arrows move, E and Q go up and down, Shift goes faster.
- **Fly + joystick**, in the same menu: a stick and two buttons on the view move,
  while a finger or the mouse looks around. Chosen from the start on a touch screen.
- A waiting wheel when loading takes more than 1 second: a scene, an example, the
  STL files, the 3D view.
- 3D view: a _Home view_ button, back to the whole scene as at first.
- Three examples: the small solar furnace of NREL (from Tonatiuh), a field of
  1,971 pentagonal heliostats (benchmark of Tonatiuh++) and an ideal parabolic
  dish, whose power and flux are known.

### Changed

- 3D view: Fly is the mode by default; choose _Orbit_ in the menu of the view to
  turn around the scene as before.
- _Load example_: all the names follow the same order (kind of plant, name, size,
  number of mirrors), with the solar towers together.

### Fixed

- Without WebGL 2, or when the 3D view fails, the editor no longer disappears: a
  message takes the place of the view, and the tree, the forms and the text go on.
  A message also shows while the browser has taken back the view's graphics memory.
- The editor no longer disappears, with the unsaved edits, when the file of the 3D
  view or of the YAML tab cannot be loaded (offline, or a new version published
  while the page is open): a message says to save or export, then reload the page.
- Phone on its side: the options of the 3D view (⚙) no longer go out of the view;
  they scroll, so _Follow typing_ can be reached.

## [0.5.1] — 2026-12-27

Large scenes turn smoothly on a phone.

**Host pages**: nothing to change but the version and its checksum.

### Changed

- Large scenes: the 3D view asks far less of the graphics card, which matters most
  on a phone. The Odeillo example takes 6 draws per image instead of 20,679.

## [0.5.0] — 2026-12-26

Large scenes open and are edited much faster, the app has a day and a night
theme, and two real installations of PROMES-CNRS join the examples: the solar
furnace of Odeillo and the Thémis tower.

**Host pages**: nothing to change for the theme, the editor stays dark unless
asked otherwise (`theme`). On a large scene `onChange` may now come up to half a
second after the typing: call `getText()` before a run or a save started from a
keyboard shortcut. `followTyping: 'always'` keeps the previous behaviour.

### Added

- Day and night themes, for the panes, the YAML editor and the 3D view. The app
  follows the system; a menu of the toolbar sets one, kept for the next visit.
  Embedded, the host decides (`theme`, `setTheme`, `onThemeChange`,
  `toolbar.theme`): the editor stays dark unless told otherwise.
- Find a node by name or anchor above the scene tree, closed lines included:
  Enter and Shift+Enter go to the next and previous one.
- Example: the 1 MW solar furnace of Odeillo (PROMES-CNRS), with its 63 heliostats
  and its concentrator, 20,666 mirrors in all, and the doors that set its power.
  The concentrator has a slope error of 2 mrad, fitted on the highest flux of the
  real furnace, about 10 MW/m². A transparent square of 1.5 m x 1.5 m at the focus
  is the target for the flux.
- Example: the Thémis solar tower, with the 107 heliostats used by PROMES-CNRS,
  of 9 modules and 52 mirrors each. Two transparent targets for the flux: the main
  focal point (4 m x 4 m) and Mini-Pégase (1.5 m x 1.5 m).

### Fixed

- Touch screens: the text of the form fields is 16 px as meant, so that iOS does
  not zoom in on them.
- Holes that Solstice does not cut (D10), on a surface drawn with fewer slices
  than Solstice uses: the warning was missing for a hole touching the side of a
  grid triangle (#12) and for a contour crossing itself (#13).
- Turning or moving the 3D view no longer selects the object under the pointer
  when the button is released.

### Changed

- Large scenes: typing no longer waits for the scene, in the YAML pane, the forms and
  the sun direction. The tree, the 3D view and the diagnostics follow after a pause of
  half a second, or on Enter in a field; undo, save and export always have what was
  typed. Embedded, `onChange` reports that typing once, after the pause, and
  `getText()` gives it at once.
  _Follow typing_, in the options of the 3D view, turns the pause off or always on;
  _Automatic_ waits only when the computer is too slow for the scene
  (`followTyping` and `onFollowTypingChange` for a host).
- Large scenes: an edit sends only the objects it changes to the graphics card.
- Large scenes: the scene tree draws only the lines in view. Loading, selecting and
  editing are faster and take less memory. Each line of the tree is on one row, long
  details cut with "…", their text in the tooltip.
- Heliostat fields load faster (#92): mirrors that differ only by their focal
  length are cut once, and an anchor aimed at by a whole field is found at once.
- The 3D view of a large field moves smoothly (#92): opaque objects are drawn
  together, in a few calls however many they are, instead of two per object.
- Mirrors stand out from the background of the 3D view: they were nearly as dark
  as it. Tinted back faces are brighter too, and a selected object keeps some of
  its own colour.
- Night theme: secondary text and errors are lighter, for a contrast of 4.5 to 1
  on every background (`--sg-muted`, `--sg-error`), and the options over the 3D
  view are less transparent. Search matches of the YAML editor are readable too.

## [0.4.0] — 2026-12-23

The host page can show an error of a Solstice run on the item it is about, and
files with Windows line ends are edited at the right place.

**Host pages**: nothing to change. To show the errors of a run, call
`setDiagnostics(errors)` after it, only if the text is still the one Solstice
ran on; a click on a message then selects its item. `selectAt` is there for a
page with a list of its own.

### Added

- `selectAt(line, column)` on the editor's handle: selects the node at the
  place of a Solstice error (`docs/EMBEDDING.md`, _Solver errors_).
- `setDiagnostics(list)`: lists Solstice's messages with the editor's own,
  until the text changes.
- A click on a message that has a line selects the item there.

### Changed

- When only the 3D view is shown, a node selected by the host or from a message
  brings the text panes back: _Text_ on a phone, _Both_ on a larger screen.

### Fixed

- YAML pane, in a file with Windows line ends (CRLF): typing changed the text
  at the wrong place, one character too early per line above. Error marks and
  the cursor were off as well. Lines added there now end like the file's own.
- 3D view: a scene opened after another is seen from the same angle as when it
  is opened first (it could be framed from below, #84).
- 3D view: a ground at z = 0 hides the grid instead of flickering against it,
  and the axes show on it (#85).
- The tree scrolls back to a node revealed again while selected.
- Embedded: the menus and sliders keep the browser's own padding and border,
  whatever the host page sets on them.

## [0.3.0] — 2026-12-23

The library is ready for solstice-web: it installs as a package, and leaves to
the page around it what that page decides. The standalone app does not change.

**Host pages**: `toolbar.example` is gone; pass `examples` for a _Load
example_ menu. The editor's name and its Text/Both/3D switch are now off by
default (`toolbar.title`, `toolbar.focus`).

### Added

- The release archive installs as a package: `npm install <its URL>`.
- `examples` option: the scenes of the _Load example_ menu.

### Changed

- Embedded, the editor no longer shows what the host decides: its name, the
  Text/Both/3D switch (still shown where the panes do not fit side by side),
  and _Run from_ when the host gives `runDir`.
- The library no longer holds the standalone app's demo scenes: the archive
  unpacks to 1.8 MB less.

### Fixed

- The `runDir` a host gives is kept for a scene picked in the editor
  (`examples`, `toolbar.open`), not only through `setYaml`.
- A host's padding on bare `select` and `input` no longer cuts the _Add
  entity_ and _Add shared_ menus.

## [0.2.0] — 2026-12-23

Forms now also cover pivots, clips, normal maps, names and anchors; entities
and shared items can be added, duplicated and deleted; and pivots turn for
the sun.

**Host pages** have nothing to change from 0.1.0. New and optional: the sun
direction (`sun`, `setSun`, `getSun`, `onSunChange`). Two behaviours differ:
`onSelect` gives a node without a `name` its anchor instead of its kind, and
`setAssets` no longer moves the camera.

### Added

- `CHANGELOG.md`: each pull request adds its notable changes under
  _Unreleased_; a release moves them under its version.
- Agent skills `pr-author`, `audit` and `ux-audit` (#41), and `release`.
- Material form: a _sides_ selector makes a material double-sided (its
  descriptor written as both `front` and `back`, same meaning) or
  single-sided (keeping the side chosen when they differ), as one undo step.
- Pivot form: switch `x_pivot` and `zx_pivot`, edit `ref_point` and
  `spacing`, and choose the target (an anchor identifier, a direction, a
  position, or the sun through an alias to the top-level sun).
- Names and anchors forms: rename an entity, a template or an anchor
  (checked as Solstice reads names, and against the siblings' names), edit
  an entity's `primary` and an anchor's `position` or image focals. The
  form lists the pivot targets that mention a name, since a rename does not
  update them.
- Clip form: edit a shape's polyclips (operation, `circle` parameters,
  `vertices` as an x/y table), add an `AND` or `SUB` polyclip, reorder or
  remove one; the list keeps its style (block or flow) and its comments.
- Normal map form: add a descriptor's `normal_map` by typing its path,
  edit it, or remove it. Diagnostics now check a normal map's content
  (`path` required, no other key) and warn about one on a mesh shape.
- Sun direction of the run: azimuth and elevation in the 3D view options,
  as `solstice -D` takes them (degrees, its bounds), with an arrow along
  the sunlight and the option to pass to Solstice. The file is not changed.
- Pivots: the 3D view turns every `x_pivot` and `zx_pivot` for the sun
  direction, as Solstice solves them (sun, direction, position and anchor
  targets). Diagnostics report an anchor identifier that resolves to
  nothing (with Solstice's rules: entities above the pivot, `self.` for the
  enclosing one), an anchor that moves with a pivot, a zero target
  direction, and a pivot Solstice cannot orient, at load or for the chosen
  direction.
- Pivot rays: the 3D view draws, for each oriented pivot, the sunlight at its
  `ref_point`, its normal, the reflected ray and the target point, with a
  legend and a _Pivot rays_ option to hide them.
- Host page: `mount`'s `sun` option, `setSun` and `getSun`, and
  `onSunChange`, so a host that runs Solstice sets the direction the editor
  shows.
- Forms: units next to the values that have one (W/m², °), and "Lengths:
  scene unit (usually m)" once per form, since Solstice leaves lengths free
  (AUD-01, #55).
- Forms: a parameter missing or invalid in the file is marked on its field,
  with the message of its diagnostic, e.g. `std_dev` after switching the sun
  to `gaussian` (AUD-02, #56).
- Forms: a help text for each parameter, from the Solstice manual pages,
  behind the _?_ after its name (AUD-03, #58).
- Forms: step a number with ↑ ↓ or the wheel (Shift: coarse, Alt: fine),
  Page Up / Page Down, or the − and + buttons of touch screens, within the
  bounds of Solstice; a burst is one undo step (AUD-04, #59).
- Tree: _Expand all_, _Collapse all_ and _Expand / Collapse instances_;
  template instances start closed, and selecting a node in one opens it
  (AUD-07, #61).
- Tree: a double-click on a node reached through an alias, or a click on its
  `*alias` tag (also on an object's material), selects its definition
  (AUD-08, #62).
- Tree: _Group by kind_ lists the items under headings; the order of the
  file stays the default (AUD-06, #60).
- Examples of real installations by PROMES-CNRS, from the LABEX SOLSTICE
  tutorials: the MICROSOL-R parabolic troughs, a linear Fresnel system and a
  solar tower with 393 heliostats. _Load example_ is now a menu (AUD-09, #63).
- _Add entity_ (tree) and _Add child_ (properties): an empty entity, or one
  holding an instance of a template of the file.
- Project folder: drop a folder on the app, as well as opening it with its
  button; open the STL or PPM files a scene is missing to add them to it;
  choose an STL or a normal map among the opened files. Normal maps are now
  checked as Solstice reads them (missing file, unreadable PPM, CRLF, 16-bit
  binary byte order).
- Save the open scene to its file (button or Ctrl+S) and read the folder
  again (_Reload_), in Chrome and Edge, for a folder picked or dropped. The
  app asks before overwriting a file that another program changed. Where
  there is no file to write, _Save_ is disabled and its tooltip says why.
- Large scenes: the 3D view draws only when something changes, identical
  objects share one mesh, and an edit no longer moves a camera the user has
  placed.
- Rename an anchor (`&name`) in the properties, with all its aliases.
- _Add shared_: a top-level material, medium or spectrum, placed before what
  can use it, its required parameters then marked until filled in. The media
  of a dielectric and a spectrum of the file can be chosen in the forms, and
  the three duplicated or deleted.
- _Add object_: a shape in an entity or a geometry, its required parameters
  then marked until filled in. An object's shape and material can be chosen
  in its form, and objects and geometries duplicated or deleted.
- An entity that contains itself through an alias is reported.
- Duplicate and Delete buttons for an entity, a template or an instance. A
  copy takes the next free name (a template, the next free anchor); an
  element that an alias still uses is not deleted.
- `THIRD_PARTY_LICENSES.txt` names the PROMES-CNRS example scenes.

### Changed

- The button that turns a value into a wavelength table reads _per
  wavelength_ instead of _spectrum_ (AUD-03, #58).
- Tree: a node without a `name` shows its anchor (`mirror`, `facet`) instead
  of its kind, which moves to the detail; a template shows its anchor first.
  A host's `onSelect` gets the same label as `name` (AUD-05, #57).
- The legend of the pivot rays names them in full ("reflected ray",
  "target point").
- Releases are cut from the Actions tab (_Release → Run workflow_, with the
  version and the commit) instead of by pushing a tag. A `build` job with a
  read-only token runs the checks and packs the archive; a `publish` job,
  which installs nothing, publishes the release `vX.Y.Z — YYYY-MM-DD` with
  this file's section as its notes, once both files are attached, and so
  creates the tag. Versions are `X.Y.Z` only.

### Fixed

- A read-only form without a `normal_map` no longer invites to type one.
- Sun direction control: emptying one angle says that both are needed and
  stops showing the last `-D` option.

## [0.1.0] — 2026-12-15

First release of the library build for host pages, such as solstice-web
(`docs/EMBEDDING.md`).

### Added

- Open a Solstice YAML file (picker, drag and drop, built-in examples),
  parsed as YAML 1.1. Export is byte for byte identical when nothing was
  edited; an edit changes only its span (text patches, ADR 0002).
- Outline tree of the sun, atmosphere, entities, templates, geometries,
  materials, media and spectra, with aliases flagged; a raw properties
  panel; selection shared by the tree, the 3D view and the YAML editor.
- 3D view (Z up), built from the model: cuboid, cylinder and sphere (ports
  of Star-3DUT), STL files (ASCII and binary, paths resolved from a run
  folder), plane, parabol, parabolic-cylinder, hyperbol and hemisphere
  clipped and meshed as the solver does (ADR 0005); entity hierarchy,
  object transforms, template instances, anchors; colours by material,
  tinted back faces.
- Editing:
  - validated forms for transforms, shapes, the sun, materials and
    spectra (table, paste from a spreadsheet, CSV import, preview);
  - switching a sun shape or a material descriptor, removing an optional
    key;
  - a synchronised YAML editor (CodeMirror 6, ADR 0007) with one undo and
    redo history;
  - a shared alias policy: _Edit all usages_ or _Copy here_.
- Numbers read from the scalar text as Solstice does (`strtod`, `strtol`).
- Diagnostics with source positions and links to the spec: structure of
  the file, entities, pivots, objects, sun, materials, spectra, media and
  the atmosphere.
- Phones and tablets: focus mode (text or 3D), compact overlays, touch-sized
  controls.
- Embedding: `mount(element, options) → handle`, one store per instance,
  CSS scoped under `.solstice-gui` and themed through `--sg-*`, `specUrl`,
  `guardUnsaved`, `panes`; library build (ES module, `.d.ts`, lazy 3D
  chunk) with its spec links pinned to the build's commit.
- Releases: a reproducible archive of the library build and its SHA-256
  on each GitHub release (`scripts/pack-lib.sh`); every workflow pins its
  actions to commit SHAs, kept current by Dependabot.
- Third-party licence notices of the bundled packages.
- GitHub Pages deployment of the standalone app after a green CI on `main`.
- Documentation: format reference verified against the Solstice sources,
  architecture, ADRs, open questions, roadmap, embedding guide, agent guide
  and skills.

[Unreleased]: https://github.com/eguillot/solstice-gui/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/eguillot/solstice-gui/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/eguillot/solstice-gui/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/eguillot/solstice-gui/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/eguillot/solstice-gui/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/eguillot/solstice-gui/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/eguillot/solstice-gui/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/eguillot/solstice-gui/releases/tag/v0.1.0
