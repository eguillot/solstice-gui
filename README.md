# solstice-gui

A static web tool to **view and edit [Solstice](https://gitlab.com/meso-star/solstice)
YAML scene files** — the solar concentrator simulator by Méso-Star.

Load a scene written by hand (cuboids, cylinders, clipped planes, parabols,
STL meshes, templates, pivots…), explore its entities in a tree and in 3D,
edit it through validated forms or as text, and get back a YAML that stays
**identical to your original** except for what you changed (comments,
anchors/aliases and ordering preserved).

Everything runs in your browser: no backend, your files never leave your machine.

**Try it online: <https://eguillot.github.io/solstice-gui/>** (pick a scene in
_Load example_ or open your own file).

![The MICROSOL-R example: scene tree, 3D view with the pivots turned for the sun, and the form of the selected parabolic-cylinder](docs/images/screenshot.webp)

It does not run simulations: Solstice does, on your machine or in the browser
with [solstice-web](https://github.com/eguillot/solstice-web), which this
editor is meant to join.

## Features

**Open and save**

- A `.yaml` scene with its STL and PPM files: single files, or a folder,
  picked or dropped. Read as YAML 1.1, like Solstice.
- _Export_ downloads the YAML, with nothing changed but your edits.
- In Chrome and Edge, a scene opened from a folder (or dropped) can be written
  back with _Save_ (Ctrl+S) and read again with _Reload_.
- Examples, with real installations by PROMES-CNRS: MICROSOL-R parabolic
  troughs, a linear Fresnel system, a solar tower with 393 heliostats. The
  solar furnace of Odeillo (20,666 mirrors) and the solar tower of Thémis (107
  heliostats of 52 mirrors) are rebuilt from published plans.

**See**

- Scene tree: sun, atmosphere, entities, templates and instances, geometries,
  materials, media, spectra, pivots and anchors, with the aliases flagged. Find
  a node by its name or anchor.
- 3D view of every Solstice shape: cuboid, cylinder, sphere, STL, and the
  clipped plane, parabol, parabolic-cylinder, hyperbol and hemisphere, meshed
  as Solstice does. Colours by material, front and back sides, anchors.
  Day and night themes. Fly through the scene or orbit around a point.
- Sun direction (azimuth and elevation, as `solstice -D` takes them): pivots
  turn as Solstice turns them, with the sunlight, normal, reflected ray and
  target of each one.
- Diagnostics on the whole file, each with its line, and a link to the rule of
  the Solstice format it breaks. Normal maps (PPM) are checked, not drawn.

**Edit**

- Forms with units, bounds and help for transforms, shapes and their clips,
  the sun, materials, spectra (table, paste, CSV import), media, pivots, names
  and anchors.
- Add, duplicate and delete entities, template instances, objects, materials,
  media and spectra; rename an anchor with all its aliases.
- Put heliostats in standby, disable them or turn them on again, one by one, several (click, rectangle, lasso) or all at
  once.
- A YAML editor in step with the tree, the forms and the 3D view, and one
  undo/redo history for all of them.
- Text reached through an alias is changed only once you choose: _Edit all
  usages_ or _Copy here_.

It also works on phones and tablets (not yet checked on a real iPhone or
iPad), and can be [embedded in another web page](docs/EMBEDDING.md).

Next: distance measurement, screenshots, faster drawing of large heliostat
fields. See the [roadmap](docs/ROADMAP.md) and the [changelog](CHANGELOG.md).

## Development

Requires Node.js ≥ 20.19.

```sh
npm install
npm run dev        # http://localhost:5173
```

Other commands: `npm test`, `npm run e2e` (Playwright), `npm run lint`,
`npm run typecheck`, `npm run build`, `npm run preview`, and
`npm run build:lib` (library for host pages, `docs/EMBEDDING.md`).

## Documentation

- [Solstice format reference](docs/solstice-format.md) — checked against the
  `solstice-input(5)` man page **and** the reference parser, with divergences listed
- [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) ·
  [Open questions](docs/OPEN_QUESTIONS.md) · [Decisions](docs/decisions/) · [Audits](docs/audits/)
- [Sizes of real installations](docs/PLANTS.md) — towers, troughs, Fresnel, solar furnaces
- [Contributing](CONTRIBUTING.md) · [Agent guide](AGENTS.md)

## License

[GPL-3.0-or-later](LICENSE), like Solstice. This project is not affiliated
with Méso-Star.

The MICROSOL-R example is © CNRS 2017, the linear Fresnel and solar tower
examples © CNRS 2018, GPL v3 or later: tutorials by PROMES-CNRS from the
[LABEX SOLSTICE site](https://www.labex-solstice.fr/solstice-software/).
The Odeillo example is written by `scripts/odeillo.ts`, from the field plan of
PROMES-CNRS ([8005925](https://zenodo.org/records/8005925), CC BY 4.0) and the
thesis of F. Hénault (1987), both cited in the file.
The Thémis example is written by `scripts/themis.ts`, from E. Guillot, _Thémis
solar tower plant: a short technical description_, PROMES-CNRS, 2026
([10.5281/zenodo.25632549](https://doi.org/10.5281/zenodo.25632549), CC BY 4.0),
and the same thesis.
The NREL furnace example is converted from a scene of
[Tonatiuh](https://github.com/iat-cener/tonatiuh) (GPL v3 or later), and the
field of pentagonal heliostats from the benchmark of Tonatiuh++, by M. J. Blanco
([10.5281/zenodo.20395329](https://doi.org/10.5281/zenodo.20395329), CC BY 4.0);
each file lists what was changed.
