# ADR 0009 — Drawing opaque objects together

**Status:** accepted (2026-12), amended (2026-12): one real draw per batch

## Context
Each object was two three.js meshes, one per side, under one React component
per entity. A field of 1 000 heliostats took 4 005 draw calls, and preparing
them filled the whole time of an image
([#92](https://github.com/eguillot/solstice-gui/issues/92)). The number of
objects is the limit, not that of triangles.

## Decision
- **One `BatchedMesh` per pair of front and back materials**
  (`src/scene/batches.ts`), split only above 5 million vertices. three.js
  provides it: no dependency. Each object is a matrix.
- **One draw for the batch, not one per object** (amendment). `BatchedMesh`
  lists one range of its buffers per object in one call, but a phone most
  likely takes them one by one: on an iPhone 16 Pro, Odeillo (20 679 ranges,
  226 000 triangles) was jerky, and the solar tower (791 ranges, 423 000
  triangles) smooth. So each object has its own copy of its mesh, whose
  vertices carry the number of the object (`objectIndex`), read by the shader
  instead of `gl_DrawID`. The copies are side by side and drawn as one range.
- **A mesh repeated so much that its copies would weigh is drawn by
  instances** (`InstancedMesh`): the costliest first, until the copies of the
  others are under 1 million vertices, 28 MB.
- **Both sides in one pass.** Solstice's front is made of clockwise triangles,
  which WebGL calls back-facing. The double-sided material has the front's
  parameters, and `gl_FrontFacing` picks the back's. This patches the shader
  of `MeshStandardMaterial` (`onBeforeCompile`).
- **The selection is in the instance's colour**, its red read by that shader as
  "glows" when it is 0; green and blue say in the same way that a heliostat is in
  standby or disabled (ADR 0010). A click gives the instance, hence the object.
- **Batches are plain three.js objects**, driven by one component. React no
  longer follows the tree of entities: `placement.ts` computes the world
  matrix of every object and anchor.
- **An edit changes only what is new**: the matrices of the objects that
  moved, and the part of the buffers of the objects whose mesh changed. A new mesh
  takes the room of one no longer drawn, or the spare room (an eighth of the
  buffers, at least the largest mesh again). A batch is built again when a
  mesh does not fit, or when less than a quarter of its buffers is used.
- **Transparent and wireframe objects stay alone**, one mesh per side: their
  drawing order matters.

## Consequences
- 1 000 heliostats take a handful of draws, with or without the browser
  extension `WEBGL_multi_draw`. A slot no longer used after an edit splits the
  range in two.
- Objects out of view are no longer left out one by one: their vertices are
  processed.
- `MergedMesh` writes three private fields of `BatchedMesh`
  (`_multiDrawStarts`, `_multiDrawCounts`, `_multiDrawCount`): check them too
  when three.js is updated.
- Where two surfaces of different materials coincide, the one drawn last
  still wins, but batches are drawn in the order of their first object, not
  object by object: another of the two may show than before.
- The shader patch names chunks of three.js's shader: check it when
  three.js is updated. `e2e/batches.spec.ts` fails if a side, the tint, the
  selection or the single draw is lost.
