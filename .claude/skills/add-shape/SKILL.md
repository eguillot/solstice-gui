---
name: add-shape
description: Step-by-step procedure to add or complete support for a Solstice shape (cuboid, cylinder, sphere, stl, plane, hemisphere, parabol, parabolic-cylinder, hyperbol) — parameter schema, pure mesher, tests, scene registration, form, fixture and roadmap.
---

# Adding a shape

Work through the steps in order; each ends with green tests.

1. **Spec** — read the shape's section in `docs/solstice-format.md`
   (bounds, defaults, frame, front side, clip rules). Missing info → follow
   the `solstice-format` skill (OPEN_QUESTIONS + `TODO(verify)`).
2. **Schema** — `src/schema/shapes/<shape>.ts`: declarative params (type,
   bounds with open/closed ends, default, `spec` anchor). Tests: each bound
   accepted/rejected, defaults applied, unknown key rejected.
3. **Mesher** — `src/geometry/shapes/<shape>.ts`: pure function
   `(params) => { positions: Float32Array; indices: Uint32Array; normals?: Float32Array }`
   in the shape's **local** frame. No three.js scene objects, no React.
   Quadrics: clip in 2D first (`src/geometry/clip/`), refine on a grid driven
   by `slices`, then lift `z = f(x, y)`; front side = +Z.
4. **Mesher tests** (`verify-geometry` skill): vertex/triangle counts for
   given `slices`/`stacks`, bounding box, analytic checks (area, sag
   `z = r²/4f`, radius of every vertex for spheres), orientation of normals
   (front side), degenerate inputs at the bounds.
5. **Scene** — register in `src/scene/` (shape name → mesher), apply the
   object transform then the entity transform, set `userData.nodeId`.
6. **Form** (M3+) — generated from the schema; add only custom widgets.
7. **Fixture/example** — add a minimal YAML to `tests/fixtures/` (and to an
   example if it helps users); round-trip test must still pass.
8. **Docs** — tick the box in `docs/ROADMAP.md`; update the spec if you
   verified something.
