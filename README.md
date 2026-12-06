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

> **Status: M0 — foundations.** The app loads a YAML file, shows the scene
> tree and exports it unchanged. Shapes are not rendered yet. See the
> [roadmap](docs/ROADMAP.md).

## Features

|       | Feature                                                                                                                                       |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ✅    | Open a `.yaml` scene (file picker or drag & drop), YAML 1.1 like Solstice                                                                     |
| ✅    | Scene tree: sun, entities and children, templates and their instances, geometries, pivots, anchors; anchors/aliases flagged with usage counts |
| ✅    | Raw YAML of the selected node                                                                                                                 |
| ✅    | YAML syntax diagnostics with line numbers                                                                                                     |
| ✅    | Byte-for-byte faithful export                                                                                                                 |
| ⏳ M1 | 3D rendering of cuboid, cylinder, sphere, STL; transforms; selection tree ⇄ 3D                                                                |
| ⏳ M2 | Clipped quadrics: plane, parabol, parabolic-cylinder, hemisphere, hyperbol; anchors                                                           |
| ⏳ M3 | Validated forms, undo/redo, synchronised YAML editor, shared-alias handling, full spec diagnostics                                            |
| ⏳ M4 | Sun azimuth/elevation control, `x_pivot` / `zx_pivot` resolution                                                                              |
| ⏳ M5 | Project folders (YAML + STL + PPM), entity add/duplicate, measurements                                                                        |

## Quick start

Requires Node.js ≥ 20.19.

```sh
npm install
npm run dev        # http://localhost:5173
```

Then open [`examples/heliostat-field.yaml`](examples/heliostat-field.yaml).

Other commands: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run preview`.

**Online demo: <https://eguillot.github.io/solstice-gui/>** (click _Load example_ or open your own file).

## Documentation

- [Solstice format reference](docs/solstice-format.md) — checked against the
  `solstice-input(5)` man page **and** the reference parser, with divergences listed
- [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) ·
  [Open questions](docs/OPEN_QUESTIONS.md) · [Decisions](docs/decisions/)
- [Contributing](CONTRIBUTING.md) · [Agent guide](AGENTS.md)

## License

[GPL-3.0-or-later](LICENSE), like Solstice. This project is not affiliated
with Méso-Star.
