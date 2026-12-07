---
name: verify-geometry
description: How to check a mesher, a clip or a transform against a reference — a Solstice OBJ dump when Solstice is available, otherwise analytic values (clipped disc area, parabola sag z = r²/4f, sphere radius, transform of known points). Use when writing or reviewing geometry tests or closing a TODO(verify).
---

# Verifying geometry

## 1. Reference from Solstice (preferred, when available)

```sh
solstice -g format=obj:split=object -D 0,90 -o out.obj scene.yaml
```

- Put the scene in `tests/fixtures/verify/<case>.yaml`, commit the OBJ next to
  it (`<case>.solstice.obj`) with the Solstice version in a header comment.
- Compare in a Vitest test: same bounding box (tolerance 1e-6 × size), same
  surface area (±0.5 %), and for transforms the image of a few known points.
  Quadric grids follow the solver (same slices and grid, OPEN_QUESTIONS Q9
  resolved), but clipped cells are triangulated differently: compare areas
  and bounds, not vertex-for-vertex.
- Pivots depend on the sun: always pass the same `-D az,el` as the test.
- A successful comparison closes the matching OPEN_QUESTIONS entry: move it
  to _Resolved_ with the command and the Solstice version.

## 2. Analytic references (always)

| Case                                   | Check                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| plane clipped by circle r (segments n) | area = n/2 · r² · sin(2π/n) (polygon), → πr² as n grows                                       |
| AND rectangle then SUB circles         | area = rect − Σ circle polygons (if disjoint)                                                 |
| parabol focal f                        | every vertex: `z = (x² + y²) / (4f)`; vertex at origin                                        |
| parabolic-cylinder                     | every vertex: `z = y² / (4f)`, independent of x                                               |
| hemisphere R                           | every vertex: `x² + y² + (z − R)² = R²`, `z ≤ R`                                              |
| hyperbol                               | every vertex satisfies the quadric in `solstice-format.md#hyperbol`                           |
| cylinder r h (slices s, stacks k)      | `z ∈ [-h/2, h/2]`; `s·(k+1)+2` vertices; `2·s·(k+1)` triangles; first vertex `(r, 0, -h/2)`   |
| sphere R                               | every vertex at distance R; triangle count `2·slices·(stacks−1)` (for a UV sphere with poles) |
| cuboid size s                          | bbox = ±s/2; 12 triangles; outward normals                                                    |
| transform                              | `[R                                                                                           | T]`applied to unit axes gives the columns of`Rx·Ry·Rz` plus T |
| sun direction                          | `-D0,0 → (−1,0,0)`, `-D90,0 → (0,−1,0)`, `-Daz,90 → (0,0,−1)`                                 |

## 3. Normals / front side

Quadrics: front = +Z in the local frame → triangle winding must give normals
with positive z. Closed meshes: front faces outward. STL: Solstice treats
**clockwise** triangles as front (opposite of the usual convention).
