# ADR 0005 — clipper2-ts for quadric clipping

**Status:** accepted (2026-12)

## Context
Quadrics (`plane`, `parabol`, `parabolic-cylinder`, `hyperbol`,
`hemisphere`) are carved by polyclips: `AND`/`SUB` with circles or arbitrary,
possibly concave or self-intersecting polygons
([format: clip](../solstice-format.md#clip)). Solstice meshes them by clipping
every triangle of a 2D grid against each contour with Star-CliPpeR, which
wraps **Clipper2** (Angus Johnson) with the even-odd fill rule. A general
polygon boolean engine is needed; writing one is out of scope and would
diverge from Solstice on edge cases.

## Decision
Add **`clipper2-ts`** (runtime dependency, pinned to 3.0.0): a TypeScript
port of Clipper2 tracking the upstream repository, ESM, no dependencies,
Boost Software License 1.0 (compatible with GPL-3.0-or-later). Use its
integer API (`Clipper64`, `PolyTree64`) with Star-CliPpeR's fixed-point
scale (2²⁰) and its `float` round trip on clipped polygons, so vertices match
the solver's rounding; the triangulation of clipped polygons differs (earcut
instead of Star-Polygon). Polygons with holes are
triangulated with three.js `ShapeUtils` (a math helper, not a scene object).

Considered: `clipper2-js` (older port, last release 2024), `clipper2-wasm`
(WASM build: async loading, larger), `clipper-lib` / `js-angusj-clipper`
(Clipper 1, not what Solstice uses), a hand-written convex clipper (cannot
handle concave or self-intersecting contours).

## Consequences
- The clip pipeline (`src/geometry/clip/`) is a port of the solver's and is
  tested against analytic areas; differences are listed as divergences (D10,
  D12).
- JS numbers limit clipping to ±2³³ (vs ±2⁴⁰ in Star-CliPpeR): scenes beyond
  are reported, not drawn (D12).
- About 110 kB minified (30 kB gzipped) at most added to the 3D chunk once quadrics are rendered (less after tree shaking).
- Upgrades: re-run the clip tests; Clipper2 behaviour changes are upstream
  changes to Solstice too, once Star-CliPpeR follows.
