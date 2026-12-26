# ADR 0009 — Drawing opaque objects together

**Status:** accepted (2026-12)

## Context
Each object was two three.js meshes, one per side, under one React component
per entity. A field of 1 000 heliostats took 4 005 draw calls, and preparing
them filled the whole time of an image
([#92](https://github.com/eguillot/solstice-gui/issues/92)). The number of
objects is the limit, not that of triangles.

## Decision
- **One `BatchedMesh` per pair of front and back materials**
  (`src/scene/batches.ts`), split only above 5 million vertices. three.js
  provides it: no dependency. Each mesh is stored once per batch, each object
  is a matrix.
- **Both sides in one pass.** Solstice's front is made of clockwise triangles,
  which WebGL calls back-facing. The double-sided material has the front's
  parameters, and `gl_FrontFacing` picks the back's. This patches the shader
  of `MeshStandardMaterial` (`onBeforeCompile`).
- **The selection is the instance's colour**, white or black, read by that
  shader as "glows". A click gives the instance, hence the object.
- **Batches are plain three.js objects**, driven by one component. React no
  longer follows the tree of entities: `placement.ts` computes the world
  matrix of every object and anchor.
- **An edit changes only what is new**: the matrices of the objects that
  moved, and the part of the buffers of the meshes that changed. A new mesh
  takes the room of one no longer drawn, or the spare room (an eighth of the
  buffers, at least the largest mesh again). A batch is built again when a
  mesh does not fit, or when less than a quarter of its buffers is used.
- **Transparent and wireframe objects stay alone**, one mesh per side: their
  drawing order matters.

## Consequences
- 1 000 heliostats take a handful of calls. Without the browser extension
  `WEBGL_multi_draw`, three.js makes one call per visible object, with the
  same image.
- Where two surfaces of different materials coincide, the one drawn last
  still wins, but batches are drawn in the order of their first object, not
  object by object: another of the two may show than before.
- The shader patch names chunks of three.js's shader: check it when
  three.js is updated. `e2e/batches.spec.ts` fails if a side, the tint or the
  selection is lost.
