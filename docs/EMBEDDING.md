# Embedding solstice-gui

Status: **implemented on this side**, not used by a host yet ([ADR 0006](decisions/0006-embedding-in-solstice-web.md)).
Written for [solstice-web](https://github.com/eguillot/solstice-web), whose M3
is to integrate this scene editor with its WASM engine: as a package pinned to
a release, React inside it only (its ADR 0012). What is marked ✅ is in the
code and tested. Names may still change before 1.0: pin a version.

## What the host gets
A scene editor for one Solstice YAML file: outline tree, properties, 3D view,
diagnostics, and validated forms and text edits that leave the rest of the
file byte-for-byte intact. The host keeps the project (files,
storage, runs); the editor reads the scene and the assets the host gives it
and reports changes back.

## API

`mount()` ✅ (`src/app/mount.tsx`), packaged by `npm run build:lib` ✅ (see
"Library build") and published as a GitHub release archive ✅ (see
"Releases"). The host installs the archive as a package, or copies its folder
and imports it by path (`./vendor/solstice-gui/solstice-gui.js`).

```js
import { mount } from 'solstice-gui';    // ES module, React inside
import 'solstice-gui/style.css';         // scoped under .solstice-gui

const editor = mount(element, {
  yaml: { path: 'scene.yaml', text },      // the file to edit
  assets,                                  // see "Assets"
  runDir: '',                              // project root: see "Run folder"
  panes: { tree: true, properties: true, view3d: true, yaml: true }, // the default
  toolbar: { open: false, export: false, title: false, focus: false, theme: false }, // the default
  specUrl: 'https://github.com/eguillot/solstice-gui/blob/main/docs/solstice-format.md',
  guardUnsaved: false,                     // no window.confirm / beforeunload
  onChange({ path, text, patches }) {},    // after every edit, undo, redo (not setYaml)
  onSelect({ id, kind, name }) {},         // outline / 3D / YAML selection; id: usage path, null for none or for several heliostats
  onDiagnostics(diagnostics) {},           // parse, schema, STL, PPM, mesh and pivot diagnostics, on change
  sun: { azimuth: 225, elevation: 35 },    // solstice -D225,35: see "Sun direction"
  onSunChange(sun) {},                     // the sun control or setSun changed it (null: unset)
  theme: 'dark',                           // the default; or 'light', 'system': see "Theme"
  onThemeChange(theme) {},                 // the toolbar's menu or setTheme changed it
  followTyping: 'auto',                    // the default; or 'always', 'pause': see below
  onFollowTypingChange(follow) {},         // the menu "Follow typing" of the 3D view changed it
});

await editor.ready;                        // the `yaml` above is shown, its STLs read
await editor.setYaml({ path, text }, assets?); // another file: edits and history dropped
await editor.setAssets(assets);            // STL/PPM changed: text, history, selection kept
editor.getText();                          // current YAML text (null when none)
editor.select(id);                         // reveal a node by usage path
editor.selectAt(line, column?);            // reveal the node written there: see "Solver errors"
editor.setDiagnostics(list);               // list Solstice's messages, [] removes them: see "Solver errors"
editor.setSun({ azimuth, elevation });     // or null; RangeError out of the -D bounds
editor.getSun();                           // the direction shown, null when unset
editor.setTheme('light');                  // 'dark', 'light' or 'system', else a RangeError
editor.markSaved();                        // the host saved: clears the unsaved mark
editor.unmount();                          // frees React, WebGL and caches
```

`panes` hides areas the host does not want. With `yaml: false` the right
panel shows the properties without tabs, and the host syncs its own editor
through `onChange` / `setYaml`. `view3d: false` never loads three.js. The
Text/Both/3D switch is shown only when both the 3D view and a text pane
remain, and the freed space goes to the other panes (`gridTemplate` in
`src/ui/layout.ts`). ✅

Without WebGL 2, or when the 3D view fails, `mount()` works all the same: a
message takes the place of the view, and the rest of the editor goes on. As with
`view3d: false`, the sun control and the diagnostics of the meshes are then
missing, since both belong to the view; `setSun` and `onSunChange` still work. ✅

`toolbar` turns on what a host usually has its own version of: the file
buttons (`open`, `export`), the editor's name (`title`), the menu of themes
(`theme`) and the Text/Both/3D switch (`focus`). With `focus` off, the switch still shows where the panes do
not fit side by side (a phone, a narrow container): it is then the only way
from the 3D view to the tree. ✅

`examples` fills a _Load example_ menu: a list of `{ id, title, load }`, where
`load()` returns the files as `{ path, blob }`. It is empty by default, and
the library does not hold the standalone app's demo scenes. ✅

`patches` holds one patch, `{ start, end, insert }` over the smallest span
that differs from the previous text (UTF-16 offsets). Options are read once,
at `mount`. `onChange` follows the store's `editCount`, bumped by edits,
undo and redo only. `followTyping` says when the scene follows what is typed:
`always`, after a `pause`, or `auto`, after a pause only in a scene this
computer is slow to read (more than 50 ms). Then, what is typed
in the YAML pane or in a field is reported once, after a pause of 0.5 s or when
it is left, and at `unmount()`; `getText()` always gives the text as typed. A
click on a host's button reports it first, but a keyboard shortcut does not:
call `getText()` before you run or save. An
edit made while STL files are still loading is reported too. After `unmount()`
the handle does nothing, but `ready` and a pending `setYaml` or `setAssets` still settle. The standalone app is
`mount(document.getElementById('root'), { toolbar: ALL_BUTTONS, examples: EXAMPLES })`
plus `theme`, `followTyping` and their callbacks to remember both choices
(`src/main.tsx`).

### Sun direction
The sun direction is not in the scene file: Solstice takes it on its command
line, `solstice -D azimuth,elevation` (degrees; spec: _Sun_). The editor
orients the pivots for it (spec: _Pivots_, "Solving") and draws it as an
arrow; until it is set, pivots are drawn at rest. A host that runs Solstice
(solstice-web) passes the direction it will run with as `sun`, sets it with
`setSun` when its own field changes (it turns the pivots at once: for a large
field, wait for a pause in typing), and follows the editor's sun control
with `onSunChange`, which also reports `setSun` calls. Angles are checked as
`solstice_args.c` checks `-D`: azimuth in [0, 360[, elevation in [0, 90];
`sun` and `setSun` throw a `RangeError` otherwise. The direction is kept
across `setYaml`. ✅

### Spec links
Diagnostics and forms link to `docs/solstice-format.md` at `specUrl#anchor`.
The default is pinned at build time to the commit the bundle (library or
standalone app) was built from, `…/blob/<commit>/docs/solstice-format.md`
(`SPEC_REF` in `src/app/options.ts`, set by `vite.config.ts`), so an embedded
editor links to the spec of the version it bundles. Development and tests,
and a build outside git, link to `main`. The pinned link assumes the built
commit is on GitHub: true for Pages (built from `main`) and for a host
bundling a pushed commit or tag, not for a local build of an unpushed commit
or a CI build of a pull request's merge ref, whose links may 404. A host may
still pass `specUrl`, e.g. the URL of a copy it serves itself (offline use). ✅

### Library build
`npm run build:lib` writes `dist/lib/` ✅:

| File | Content |
| ---- | ------- |
| `solstice-gui.js` | the entry: `mount`, `ALL_BUTTONS`, `DEFAULT_OPTIONS` (`src/index.ts`); React, zustand, yaml bundled inside |
| `Viewport-*.js`, `YamlEditor-*.js` | three.js and CodeMirror, loaded when first shown |
| other `*.js` | chunks shared by the above |
| `style.css` | `src/ui/app.css`, scoped under `.solstice-gui` (not `standalone.css`) |
| `types/index.d.ts` | the types of `mount`, its options, handle and events (see "TypeScript hosts") |

Every chunk is imported by a `./` path, so the browser resolves it from the
importing module's URL: the folder can be served under any base path, with no
host bundler configuration. React is built in production mode
(`process.env.NODE_ENV` replaced), since a host bundler does not process the
library again. `scripts/check-lib.mjs` checks these points after each build
(also run in CI), and `e2e/host.spec.ts` loads the build in a host page
(`e2e/host/index.html`) ✅. The page is served under a sub-path of another
origin and has a foreign stylesheet (`button`, `h2`, `ul` and `*` rules,
`.panel`). It holds two editors:
- one with its STL passed as a `Uint8Array`, the other without, which reports
  the STL missing;
- each with its own tree and lazily loaded 3D view, and no file buttons;
- the host's rules do not reach the editors, and spec links are pinned to the
  commit;
- an edit reaches only its own editor's `onChange` and `getText`;
- unmounting one leaves the other working.

The test also checks that the page has no console error and no failed
request. `package.json` maps `solstice-gui` and `solstice-gui/style.css` to
these files (`exports`), for a host that links this repository; it stays
`private`: nothing is published to the npm registry. The release archive has
its own `package.json` (see "Releases").

The build also writes `THIRD_PARTY_LICENSES.txt`: the name, version, licence
and licence text of every package bundled (`scripts/third-party-licenses.ts`,
a Vite plugin reading the bundle's modules), for the app (`dist/`) and the
library. ✅

**TypeScript hosts.** The types need `"moduleResolution": "bundler"` (their
relative imports have no extension: with `nodenext` the API is silently
untyped) and `"skipLibCheck": true` (they refer to `react`, `zustand` and
`yaml`, which the package bundles and does not install). A plain JavaScript
host has nothing to set.

### Releases
A version is cut in a pull request (skill `release`): its `CHANGELOG.md`
section and `package.json`. Once merged, the owner runs
`.github/workflows/release.yml` from the Actions tab (_Release → Run
workflow_, with the version and the commit) ✅. A `build` job, with a
read-only token, checks the version (`X.Y.Z`) and its section, runs lint,
typecheck, unit tests and e2e, the host page test included, and packs the
archive. A `publish` job, which installs nothing, then publishes the GitHub
release `v<version> — <date>` on that commit, which creates the tag. Its
notes are the CHANGELOG section, followed by the archive's commit and
SHA-256. It attaches two files:

- `solstice-gui-<version>.tar.gz`: a `solstice-gui/` folder with the library
  (`dist/lib`), `LICENSE`, `THIRD_PARTY_LICENSES.txt`, a `package.json`
  (name, version, `exports`; no dependency, no script) and `BUILD.json`
  (`version`, `commit`, `source`: the repository at that commit, the
  corresponding source under GPL-3.0);
- `solstice-gui-<version>.tar.gz.sha256`.

The archive is reproducible: `scripts/pack-lib.sh <version>` builds the same
bytes from the same `dist/lib`, with sorted names and fixed owners and dates.
The script then installs the archive in an empty folder and resolves its
entries. A host pins a version, with no npm registry involved, in one of two
ways.

As a package (from 0.3.0): the URL goes
to the host's `package.json` and the archive's SHA-512 to its lock file, which
`npm ci` checks:

```sh
npm install https://github.com/eguillot/solstice-gui/releases/download/v0.6.0/solstice-gui-0.6.0.tar.gz
```

As a folder, with no package manager:

```sh
v=0.6.0
base=https://github.com/eguillot/solstice-gui/releases/download/v$v
curl -fsSLO "$base/solstice-gui-$v.tar.gz" -O "$base/solstice-gui-$v.tar.gz.sha256"
sha256sum -c "solstice-gui-$v.tar.gz.sha256"
rm -rf vendor/solstice-gui && tar -xzf "solstice-gui-$v.tar.gz" -C vendor
```

The host may commit `vendor/solstice-gui/` (builds without network, about
2 MB per update) or fetch it at build time. Its spec links point at the
tagged commit.

The release is created as a draft with both files, then published, so a
published release always has its archive and a tag always has its release.
If a run fails, delete the draft release if one is left, fix on `main` if
needed and run it again; for a transient failure (a network error, a flaky
e2e), "Re-run failed jobs" keeps the same inputs. A published release is
never re-tagged, since hosts pin its checksum: fix forward with a new
version. Every workflow pins its actions to commit SHAs;
`.github/dependabot.yml` proposes the bumps.

### Assets
The editor asks for files by path, relative to the project root, once
`runDir` and the YAML's references are resolved (`src/io/assets.ts`):

```ts
type Bytes = Blob | Uint8Array;
type Assets = ReadonlyMap<string, Bytes> | Readonly<Record<string, Bytes>>; // path → bytes
```

Both a `Map` and a plain object are accepted. solstice-web's `project.files`
is a plain object without prototype (`Object.create(null)`, path →
`Uint8Array`), so the host can pass it as is; the editor reads it with
`Object.entries` and never through inherited keys. A missing file is reported as a
diagnostic, never thrown. A lazy provider (`get(path) → Promise<bytes>`) can be
added if projects grow too large to hand over at once.

### Run folder
Relative STL/PPM paths resolve from Solstice's working directory (Q5). The
standalone app defaults it to the YAML's folder, because a user runs
`solstice` from there. **Embedded, the host states it**: solstice-web's
worker writes every project file under `/project` at its project path and
runs Solstice after `FS.chdir('/project')`, so its working directory is the
project root and it passes `runDir: ''`.

Rule: when `runDir` is given in the options, the editor uses it as is and
**never resets it**, whether `setYaml` switches to another scene or the user
picks one in the editor (`examples`, `toolbar.open`): a scene in a subfolder
keeps resolving from the root, as in the actual run. The toolbar then has no
_Run from_ menu. ✅ Only the standalone app, which passes no `runDir`, falls back to the YAML's folder.

### Diagnostics
Version 1 of the shape, shared with the host (`src/yaml/types.ts` ✅):

```ts
interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  message: string;
  range?: [start: number, end: number];   // UTF-16 offsets in the YAML text
  line?: number; col?: number;            // 1-based, of range[0]
  spec?: string;                          // anchor in docs/solstice-format.md
}
```

### Solver errors
Solstice names the place of an input error as `file:line:column`.
`editor.selectAt(line, column)` selects the node written there and brings it
into view (tree, properties, YAML pane), and returns its usage path. ✅

- `line` and `column` are the message's own: from 1, columns in characters,
  lines ended as libyaml ends them, a byte order mark not counted
  (`src/yaml/position.ts`). Without a column, the first item of the line.
- An error in a parameter selects the node that holds it: `sun` for its `dni`,
  the entity for its `transform`.
- It returns null and keeps the selection when no node is written there (a
  comment, a line past the end) or when no file is open.
- When only the 3D view is shown, the editor shows the text panes: _Text_ on a
  compact container, _Both_ on a larger one.

`editor.setDiagnostics(list)` lists messages in the editor's diagnostics bar,
marked _Solstice_, before its own. ✅

```ts
interface HostDiagnostic {
  message: string;
  line?: number; column?: number;            // as for selectAt
  severity?: 'error' | 'warning' | 'info';   // default: 'error'
}
```

- Each call replaces the previous list; `[]` removes it. Other fields (`file`,
  `by`…) are ignored, so solstice-web can pass the errors it parses as they
  are, once filtered on the file.
- A click on a message selects its node, and the YAML pane marks its place.
- The messages go when the text changes (an edit, an undo, a redo) and with
  `setYaml`; `setAssets` keeps them. `onDiagnostics` does not report them.

For both calls, places are looked up in the **current** text. Call them for
errors in the file being edited, after a pending `setYaml` has settled, and
only if the text is still the one Solstice ran on: the editor cannot know
that it changed during the run.

## Rules the editor follows
| # | Rule | Why | State |
| - | ---- | --- | ----- |
| 1 | `mount(element, options)` is the only entry point; React is internal | the host is vanilla JS | ✅ (`src/app/mount.tsx`; `src/main.tsx` uses it; tests in `tests/mount.test.tsx`) |
| 2 | One store per instance, passed by React context; no module-level state | two editors on a page, clean unmount | ✅ (`createAppStore`, `StoreProvider`). Shared on purpose, no editor state: the quadric mesh cache (a memo of a pure function), the anchor marker geometry and materials and a scratch vector (`SceneContent.tsx`; each WebGL renderer keeps its own GPU buffers) |
| 3 | I/O through options and callbacks; file buttons optional | the host owns files and storage | ✅ (`yaml`, `assets`, `runDir`, the callbacks; `toolbar` off by default, `open` covers drag and drop, Save and Reload too; `panes` to hide the tree, the properties, the 3D view or the YAML editor) |
| 4 | `src/yaml`, `src/schema`, `src/model`, `src/geometry` import no React, DOM or three.js scene object | reuse in a Worker or the host | ✅ (rule 3 of AGENTS.md) |
| 5 | CSS scoped under `.solstice-gui`, classes prefixed `sg-`; theme through `--sg-*` custom properties | no leak into the host page, no clash with its classes (solstice-web has `.panel`, `.muted`…) | ✅ (`src/ui/app.css`, checked by `tests/css-scope.test.ts`; page rules in `standalone.css`) |
| 6 | No fixed URL, no global (`window`, `localStorage`, `location`) unless opted in | several hosts, offline use | ✅ for the spec URL (`specUrl`, default: this repository's `docs/solstice-format.md`) and the unsaved-edits guard (`guardUnsaved`, default on: `window.confirm` before discarding, `beforeunload` warning); both in `src/app/options.ts`, one `OptionsProvider` per instance |
| 7 | Sizes from the container, not the viewport | the editor is a pane of the host | ✅ (`src/ui/layout.ts`, PR #14) |

### Theme
The editor has two sets of colours, night (`dark`) and day (`light`), for its
panes, the YAML editor and the 3D view. The host decides: the `theme` option,
then `setTheme`, which keeps the file, the selection and the camera. Without
it the editor is dark, whatever the system is set to, so that it does not turn
light in a dark page. `'system'` follows `prefers-color-scheme` as it changes.
`toolbar: { theme: true }` shows a menu for the user to choose; the editor
stores nothing, so the host keeps what `onThemeChange` reports if it wants to. ✅

Custom properties the host may set on the editor's root element
(`.solstice-gui`): `--sg-bg`, `--sg-panel`, `--sg-border`, `--sg-text`,
`--sg-muted`, `--sg-accent`, `--sg-error`, `--sg-warning`, `--sg-info`,
`--sg-control` (buttons, selects), `--sg-highlight` (selection), `--sg-tag`,
`--sg-tag-alias` (anchor and alias badges), `--sg-font`, and
`--sg-color-scheme` (`dark` or `light`, for scrollbars and native controls; it
follows the theme unless set).
The values of both themes are declared with zero specificity
(`:where(.solstice-gui)`), so any host rule wins, whatever the theme and the
stylesheet order. The root carries the theme shown as `data-sg-theme`, for a
rule that applies to one of them:

```css
.solstice-gui { --sg-accent: #4fa3ff; --sg-font: Inter, sans-serif; }
.solstice-gui[data-sg-theme='light'] { --sg-accent: #0b5cad; }
```

The host's own rules on bare elements (`button`, `select`, `input`) do not
change the font, padding, border or background of the editor's buttons, menus,
fields and sliders. The rest gets through:
- the properties the editor does not set, such as `margin`, `min-height`,
  `text-transform`, `letter-spacing` or `box-shadow`;
- `background` on checkboxes;
- any rule with a class, an ID or `!important` (`.page select { … }`), which
  may win over the editor's.

The editor sets nothing outside its root: no rule on `html`, `body`, `:root`
or bare elements. The standalone app's page rules (margins, full-screen
height, and its 14 px base size) live in `src/ui/standalone.css`, which a
host does not import. The 3D view's colours (background, grid, materials)
follow `theme`, not the `--sg-*` properties: a mirror must stand out from the
background, so they go together (`src/scene/colors.ts`).

### Size
Text and spacing are in `rem`, so the whole editor follows the host page's
root font size as one block (user font settings included). The standalone
app sets a 14 px root; under a host with the default 16 px root the editor is
about 14 % larger. Buttons and selects use the theme font at the browser's
control size (0.9524 em, 13.33 px for 14 px text), whatever the host sets on
bare controls.

### Unsaved edits
The editor keeps edits in memory while its files stay open (`edited` in the
store, ADR 0007). The standalone app asks with `window.confirm` before
opening other files, and warns on leaving the page. Embedded, the host owns
the files: `mount` reports every change through `onChange`, and
`guardUnsaved: false` turns both browser prompts off, so solstice-web can use
its own dialog and its IndexedDB saving instead; `markSaved()` clears the
editor's unsaved mark (●) once the host has saved. ✅

`guardUnsaved` defaults to `true` for embedded editors too: a host that does
not turn it off gets the browser's `beforeunload` prompt on its own page
while the scene has unsaved edits. It is the safe default (no edit lost
silently); solstice-web, which saves itself, passes `false`.

## Agreed with solstice-web
- **YAML text editor.** Decided in its ADR 0012: the editor keeps its YAML
  tab, solstice-web keeps its CodeMirror editor for every file, and only one
  of them is shown on the scene at a time (no live synchronisation).
- **three.js.** Both use 0.187, and the library bundles its own copy: loaded
  twice by who opens both 3D views (accepted in its ADR 0012).
- **Packaging.** Decided there too: a dependency on the release archive's URL
  (see "Releases"). ES module only, with `.d.ts`; the 3D chunk stays lazy.
- **Cross-origin isolation.** The editor fetches nothing cross-origin, so
  COOP/COEP in the host need no change.
- **Licence.** Both GPL-3.0.
