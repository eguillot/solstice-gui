# ADR 0006 — Embeddable in solstice-web

**Status:** accepted (2026-12); the API in EMBEDDING.md is implemented, 0.1.0 released

## Context
[solstice-web](https://github.com/eguillot/solstice-web) runs Solstice in the
browser (WASM, one Worker per run) and plans, in its M3 "Integration", to
"use solstice-gui's scene editor with this engine". Both projects are under
construction, so the seams have to be chosen now, while they are cheap.

solstice-web is plain ES modules with no UI framework and no TypeScript (its
ADR 0005), three.js as its only rendering dependency, CodeMirror 6 for its
editor (its ADR 0009), projects in IndexedDB (ADR 0011) and cross-origin
isolation (COOP/COEP, ADR 0003). solstice-gui is React + R3F + Zustand
(ADR 0003) and today assumes it owns the page: one module-level store, global
CSS rules on `:root`, `body`, `button` and `select`, its own Open/Export
buttons, a hard-coded spec URL.

## Decision
solstice-gui stays a standalone static app **and** becomes embeddable, under
these constraints (details and the proposed API in
[`docs/EMBEDDING.md`](../EMBEDDING.md)):

1. **Framework-agnostic entry point.** A host mounts the editor with
   `mount(element, options) → handle`; React is an implementation detail,
   bundled inside. The host needs neither React nor TypeScript (types are
   shipped as `.d.ts` for those who want them).
2. **One store per instance.** No module-level state: the Zustand store is
   created by `mount` (or by `<App>` standalone) and passed through a React
   context. Several editors can live on one page and unmount cleanly.
3. **Explicit I/O.** Input is YAML text plus the project's files (STL/PPM
   bytes by project path, as a `Map` or a plain object) and the run folder,
   which the host states and the editor never resets (the project root for
   solstice-web); output is the exported YAML text and
   events (change, selection, diagnostics). The host owns files and storage;
   the toolbar's Open/Example/Export buttons are optional.
4. **A UI-free core.** `src/yaml`, `src/schema`, `src/model` and
   `src/geometry` never import React, three.js scene objects or the DOM, so a
   host (or a Worker) can parse, validate and mesh without the UI.
5. **Scoped CSS.** Every rule lives under the editor's root class; no rule on
   `:root`, `html`, `body` or bare elements. Colours are CSS custom properties
   the host may override.
6. **No fixed URLs or globals.** The spec link base, the lazy 3D chunk and any
   future Worker are resolved from options or `import.meta.url`, never from
   `location`; nothing is written to `window`, `localStorage` or the URL
   without an option.
7. **Shared, versioned data shapes.** Diagnostics (`severity`, `message`,
   source range, spec anchor) and the asset-provider contract are documented
   and versioned, so solstice-web can show solstice-gui diagnostics next to
   the solver's own.

The library build (a release archive that installs as a package, see
EMBEDDING.md) comes with M3; constraints 2 and 5 are applied before M3 because editing builds on
the store.

## Consequences
- Bundle: the host downloads React (about 60 kB gzipped) with the editor.
  Accepted: a rewrite without React is out of scope, and three.js is shared
  in version (both on 0.187) but bundled separately unless the host aliases it.
- Two YAML editors exist (solstice-web's CodeMirror, solstice-gui M3's). The
  M3 editor ADR must decide whether solstice-gui accepts a host-provided
  editor or embeds its own; until then the YAML pane is optional
  (`panes` option).
- The standalone app becomes a thin host of the same entry point, which keeps
  the embedding path tested by the existing e2e suite.
- Tests: a unit test mounts two instances on one page; an e2e page embeds the
  editor in a host page with a foreign stylesheet.
- Cross-origin isolation (COOP/COEP) in the host does not affect the editor:
  it loads no cross-origin resource.

Direction: **solstice-gui is embedded in solstice-web**, confirmed by the
maintainer. Considered and rejected: the other way round (solstice-web's UI
embedded in solstice-gui), because solstice-web owns the project, its
storage and the runs, while solstice-gui edits one scene. solstice-web's
ADR 0005 still describes that opposite direction ("easy to embed later (e.g.
in eguillot/solstice-gui)", runner "reusable from React"); its wording is to
be updated on the solstice-web side.

Also considered: an `<iframe>` (full isolation, but no shared project, awkward
events and asset transfer, double three.js); a Web Component with shadow DOM
(clean CSS isolation, but Vite injects styles into `document.head`, which
does not reach a shadow root, and pointer capture and focus handling get
harder; still possible later as a thin wrapper around `mount`); rewriting the editor in vanilla JS (duplicates the
work done and halts M3).
