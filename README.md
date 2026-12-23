# solstice-gui

A static web tool to **view and edit [Solstice](https://gitlab.com/meso-star/solstice)
YAML scene files** — the solar concentrator simulator by Méso-Star.

Load a scene written by hand (cuboids, cylinders, clipped planes, parabols,
STL meshes, templates, pivots…), explore its entities in a tree and in 3D,
and — soon — tweak parameters through validated forms and export a YAML that
stays **identical to your original** except for what you changed (comments,
anchors/aliases and ordering preserved).

Everything runs in your browser: no backend, your files never leave your machine.

<!-- TODO: screenshot once M1 renders shapes -->
<!-- ![Screenshot](docs/images/screenshot.png) -->

> **Status: M1 — simple shapes.** Cuboids, cylinders, spheres and STL meshes
> are rendered with their transforms and entity hierarchy; clipped surfaces
> (planes, parabols…) arrive in M2. See the [roadmap](docs/ROADMAP.md).

## Features

|       | Feature                                                                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅    | Open a `.yaml` scene with its STL and PPM files (files, or a folder, picked or dropped), YAML 1.1 like Solstice; save into the folder (Chrome, Edge) |
| ✅    | Scene tree: sun, entities and children, templates and their instances, geometries, pivots, anchors; anchors/aliases flagged with usage counts        |
| ✅    | 3D rendering of cuboid, cylinder, sphere (same meshes as Solstice) and STL, with transforms, entity hierarchy and template instances                 |
| ✅    | Colours by material; Solstice front/back side check                                                                                                  |
| ✅    | Selection synchronised between the tree and the 3D view; raw YAML of the selected node                                                               |
| ✅    | Diagnostics: YAML syntax, shape parameters (with links to the spec), missing STL and PPM files                                                       |
| ✅    | Byte-for-byte faithful export                                                                                                                        |
| ⏳ M2 | Clipped quadrics: plane, parabol, parabolic-cylinder, hemisphere, hyperbol; anchors                                                                  |
| ⏳ M3 | Validated forms, undo/redo, synchronised YAML editor, shared-alias handling, full spec diagnostics                                                   |
| ⏳ M4 | Sun azimuth/elevation control, `x_pivot` / `zx_pivot` resolution                                                                                     |
| ⏳ M5 | Measurements                                                                                                                                         |

## Quick start

Requires Node.js ≥ 20.19.

```sh
npm install
npm run dev        # http://localhost:5173
```

Then open [`examples/heliostat-field.yaml`](examples/heliostat-field.yaml).

Other commands: `npm test`, `npm run e2e` (Playwright), `npm run lint`, `npm run typecheck`, `npm run build`, `npm run build:lib` (library for host pages, `docs/EMBEDDING.md`), `npm run preview`.

**Online demo: <https://eguillot.github.io/solstice-gui/>** (pick a scene in _Load example_ or open your own file).

## Documentation

- [Solstice format reference](docs/solstice-format.md) — checked against the
  `solstice-input(5)` man page **and** the reference parser, with divergences listed
- [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) ·
  [Open questions](docs/OPEN_QUESTIONS.md) · [Decisions](docs/decisions/) · [Audits](docs/audits/)
- [Contributing](CONTRIBUTING.md) · [Agent guide](AGENTS.md)

## License

[GPL-3.0-or-later](LICENSE), like Solstice. This project is not affiliated
with Méso-Star.

The MICROSOL-R example is © CNRS 2017, the linear Fresnel and solar tower
examples © CNRS 2018, GPL v3 or later: tutorials by PROMES-CNRS from the
[LABEX SOLSTICE site](https://www.labex-solstice.fr/solstice-software/).
