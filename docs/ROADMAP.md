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
- [ ] `geometry/transform.ts` (Solstice convention) + tests; close OPEN_QUESTIONS Q1
- [ ] cuboid, cylinder, sphere meshers (close Q2)
- [ ] STL loader (ASCII + binary), relative path resolution from a run folder (Solstice's CWD)
- [ ] Entity hierarchy and object transforms in the scene; template instances
- [ ] Colours by material type; front/back visualisation
- [ ] Selection tree ⇄ 3D
- [ ] Playwright smoke test

## M2 — Clipped surfaces
- [ ] 2D clip engine (AND/SUB, circles, polygons) + area tests
- [ ] Grid-refined triangulation lifted onto quadrics
- [ ] plane, parabol, parabolic-cylinder, hemisphere, hyperbol
- [ ] Anchors displayed and selectable

## M3 — Editing
- [ ] Declarative schema → validated forms
- [ ] Text-patch commands with undo/redo
- [ ] Synchronised YAML editor (CodeMirror 6, ADR required)
- [ ] Shared alias policy (edit for all / duplicate locally)
- [ ] Full diagnostics with source positions and spec links

## M4 — Sun and pivots
- [ ] Azimuth/elevation control (`solstice -D` convention)
- [ ] `x_pivot` / `zx_pivot` solver for anchor, position, direction, sun targets
- [ ] Normals, targets and reflected rays visualisation

## M5 — Comfort
- [ ] Project folder (YAML + STL + PPM)
- [ ] Add / remove / duplicate entities, instantiate templates
- [ ] Distance measurement, screenshots

## Later
- [ ] Compare with `solstice -g` OBJ dumps
- [ ] Display simulation outputs (`solstice-output(5)`)
- [ ] Installable PWA
