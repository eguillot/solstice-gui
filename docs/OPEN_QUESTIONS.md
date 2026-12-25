# Open questions

Conventions we must not guess. Each entry: question, evidence so far, how to
close it, and where the code carries a `TODO(verify)`. Close an entry by
moving it to **Resolved** with the evidence (Solstice run, source line, test).

The fastest way to close most of them is a running Solstice: build a minimal
YAML in `tests/fixtures/verify/`, run `solstice -g format=obj -D<az>,<el> -o out.obj scene.yaml`
and compare the OBJ to our meshes (see `.claude/skills/verify-geometry`).

## Open

### Q4 — Atmosphere extinction unit/range
Prose: m⁻¹. Grammar and parser: bounded to `[0, 1]`. Is the bound a
deliberate sanity limit or a copy-paste from reflectivity? Ask upstream.

### Q6 — `primary` semantics beyond validation
Required iff the entity holds a geometry. The parser carries a FIXME about a
future `NONE/FRONT/BACK/FRONT_AND_BACK` qualifier. Visual cue only in the tool
(e.g. a badge); no geometric effect.

### Q7 — `hyperboloid_image_focals` anchors
Parser sets the anchor to `(0, 0, image)` and ignores `real` (beyond
validation). Is the intended use "the image focal point of a hyperbol defined
in the same entity"? Confirm with the beam-down example (`yaml/beam_down.yaml`
upstream).
The surface only depends on `g` and `|f − 1/2|` ([MAN5] hyperbol), so
swapping `real` and `image` gives the same one, whose upper focus is at the
smaller of the two distances. With `image > real` the anchor is therefore not
on a focus of the surface. The parser does not order them: is that case meant
to be allowed?

### Q10 — STL binary support
[MAN5] says ASCII. Does Star-STL also accept binary? The viewer can load both
anyway; the validator should warn on binary if Solstice rejects it.

### Q11 — Multi-document streams
The upstream parser tests use multi-document files (`---`). Does `solstice`
read only the first document? The tool loads the first document and warns.

### Q12 — YAML merge keys and tags
Does Solstice resolve `<<:` merge keys or explicit tags (`!!float`)? libyaml
does not implement merge keys; likely rejected as an unknown key.

### Q17 — `self.` anchor target on a `zx_pivot` (D16)
Read in the code only: `flush_deferred_target_aliases` ([PARSER]
`solparser.c` l.95-99) writes the resolved anchor into
`x_pivots[tgt->pivot.i]` whatever the pivot kind, so a `zx_pivot` keeps an
unset target and an `x_pivot` gets a wrong one. What does a run do: aim at
the origin, at a wrong anchor, or crash? Close with a Solstice run
(`-g format=obj`) of a `zx_pivot` with `target: {anchor: self.…}`. The tool
warns (`src/model/scene.ts`, `TODO(verify): Q17`).

## To report upstream (Méso-Star)

Behaviours of Solstice that look like bugs, found while porting. The tool
diverges where noted in [format: divergences](solstice-format.md#divergences-between-man5-and-the-code).

- **D10 — holes inside one grid triangle are not cut**: Star-CliPpeR
  `register_paths` triangulates each Clipper output path separately: a hole
  path is triangulated as a filled polygon, so the area is covered twice.
  Fix: triangulate an outer path with its holes (Clipper `PolyTree`).
- **Surface lost when a clipped piece touches its own side**: when a contour
  has several vertices on a side of a grid triangle, Clipper can return a
  piece whose outline passes there and touches that side again.
  `polygon_triangulate` (`polygon` `43c254b`, `polygon.c`, the ear cutting that
  `register_paths` calls) then covers only part of the piece, depending on the
  vertex it starts from. Example: a plane clipped to the unit square, then
  `SUB [[0.6869, 0.2719], [0.7112, 0.1699], [0.6898, 0.1093], [0.6606, 0],
  [0.5617, 0.0687], [0.7021, 0], [0.4342, 0.2296], [0.4964, 0.1883],
  [0.7191, 0]]`. 0.9921 m² should remain; Solstice has 0.9219 with 2 slices,
  0.9469 with 3 and 0.9840 with 5 (power and OBJ dump agree). With 2 slices,
  the loss is all in one piece of 13 vertices: run alone, the function covers
  0.007 to 0.109 m² of its 0.109 according to the first vertex, and all of it,
  whatever the first vertex, once the three touching vertices are moved 1 mm
  off the side. The tool draws the whole surface and does not warn. Fix: a
  triangulation that accepts such outlines.
- **D13 — gaussian sun `std_dev` bound**: the parser enforces `]0, 90]`
  (`solparser_sun.c`, `parse_real(…, nextafter(0, 1), 90, …)`) while the man
  page documents `]0, INF)`. One of the two should change.
- **D14 — spectrum `wavelength` bound**: the parser enforces `]0, INF)`
  (`solparser_spectrum.c`, `parse_real(…, nextafter(0, DBL_MAX), DBL_MAX, …)`)
  while the man page grammar says `[0, INF)`. A zero wavelength is
  meaningless, so the man page is the likely fix.
- **D11 — non-mapping polyclip accepted**: `parse_polyclip` returns `RES_OK`
  on its "expect a mapping" error path (`res = RES_OK; goto error;`).
- **Hemisphere disc: ignored return code** — `build_triangulated_disk`
  ([SSOL] `ssol_shape.c` l. 416-421) does not keep the result of
  `s3dut_create_hemisphere` (`res` stays `RES_OK`). With a null disc radius
  (`AND` contours all at the origin) Star-3DUT fails
  (`s3dut_create_truncated_sphere`: `z_range[0] >= z_range[1]`) and leaves the
  mesh NULL; `s3dut_mesh_get_data(NULL, …)` then returns `RES_BAD_ARG`, also
  unchecked, so release builds read `data` uninitialised (undefined
  behaviour), while debug builds stop on `ASSERT(radius > 0)`. The tool
  reports an error in that case.
- **D15 — pivot nesting check defeated by build order**: [ANIM]
  `sanim_node_add_child` refuses a pivot under any pivot ancestor
  (`is_after_pivot`), but Solstice attaches each subtree before its parent is
  attached (`solstice_entity.c` l.417-432), so a pivot two levels under a pivot
  is accepted. Either the man page should say "direct child", or Solstice
  should check once the tree is complete.
- **D16 — `self.` anchor targets of a `zx_pivot` are lost**:
  `flush_deferred_target_aliases` (`solparser.c`) stores every deferred
  target into `x_pivots`, using an index among the `zx_pivot`s (Q17). The
  deferred alias should record the pivot's kind.
- **D17 — PPM reading**: [RSYS] `image_read_ppm_stream` reads 16-bit binary
  values in the machine's byte order (PPM: high byte first), `load_image`
  (`solstice_material.c`) ignores the maximum value, and `parser_next_token`
  splits a number that crosses its 511-character buffer. Read in the code,
  not run.
- **Matte cavities: noisy, underestimated flux**: a ray in an almost closed
  matte volume bounces many times. After 64 bounces, then every 16,
  `trace_radiative_path` (`solstice-solver` `fb1b04c`, `ssol_solver.c`
  l.1057-1076) kills the path once in two and doubles the weights of the whole
  realisation if it survives, the cosine factor included, whatever flux the
  path still carries. When more than half of the paths survive 16 bounces, the
  variance has no bound: the mean is usually too low, sometimes far too high,
  and the standard error printed says little. No error is reported. The noise
  does not depend on the reflectivity, as long as it is not 0 (the path then
  stops at once: the workaround of `examples/themis.yaml`).
  Example, run with the WebAssembly build of solstice-web: a flat mirror of
  2 × 2 m sends the sun into a closed box of 4 × 4 × 4 m inside, by an opening
  of 2 × 2 m. The cosine factor is known, 0.9659, and Solstice gives it exactly
  with walls of reflectivity 0; with 0.05, 0.3 or 0.9, it gives the same
  0.968 ± 0.004 with 100,000 rays and 0.999 ± 0.033 with 1,000. On Thémis at
  270,45, a cladding of reflectivity 0.3 gives 3.97 ± 0.18 MW instead of
  4.89 ± 0.005. Fix: base the probability of survival on the remaining flux, or
  stop a path whose flux is negligible.

## Resolved

- **Q1 — Transform composition order**: `p' = Rx·Ry·Rz·p + T` (the code's
  version), not the man page's `Rx·Ry·Rz·(T + p)`. Checked on a real dump:
  solstice-web's `web/tests/fixtures/geometry.obj` (Solstice built from the
  pinned upstream sources, `-g format=obj:split=object` of its
  `heliostat-field.yaml`; solstice-web 45b767f). `tower.receiver` has
  `translation: [0, 0, 42], rotation: [90, 0, 0]` and a plane clipped to
  x ∈ [−3, 3], y ∈ [−2, 2]: Solstice writes its vertices at y = 0,
  z ∈ [40, 44] (e.g. `v 3 -1.22465e-16 40`, `v -3 1.22465e-16 44`). The
  code's version gives (x, 0, 42 + y); the man page's would give (x, −42, y).
  Test: `tests/geometry/transform.test.ts`. This settles where `T` goes; the
  axis order `Rx·Ry·Rz` (`Rz` applied first to the point) still rests on the
  code ([RSYS] `d33_rotation`): a single-axis rotation does not exercise it,
  and the dump's two-axis heliostats are turned by pivots, not `rotation:`.
- **Q2 — Cylinder vertical extent**: `z ∈ [-h/2, h/2]`. Star-3DUT
  `s3dut_create_cylinder` calls `setup_cylinder_coords(…, -0.5*height,
  +0.5*height, …)`. Our mesher ports it vertex for vertex.
- **Mesh winding of generated shapes**: Star-3DUT builds cuboid, cylinder and
  sphere with `cw_out = 1` (clockwise from outside = Solstice front outside).

- **Sun direction convention** — [MAN1] `-D az,el`: azimuth CCW from +X,
  elevation from the XY plane, vector = direction of propagation
  `−(cos el cos az, cos el sin az, sin el)`.
- **Sun as pivot target** — `target: {sun: *sun}` (value is a sun
  descriptor). [PARSER]
- **Top-level order** — free; exactly one sun, at most one atmosphere. [PARSER]
- **Empty entities** — valid (grouping nodes); `primary` forbidden there. [PARSER]
- **Transform keys** — `translation` and `rotation` are each optional. [PARSER]
- **Q3 — Clip details** — from [SSOL] `ssol_shape.c` and [SCPR]: clipping
  happens on the 2D sheet in the shape's local {X, Y} before lifting and
  transform; even-odd fill rule (winding irrelevant); a `SUB`-only list fails
  ("infinite or null punched surface"), except on `hemisphere`; circle vertex
  0 is at angle 0, counter-clockwise. See
  [format: clip](solstice-format.md#clip).
- **Q9 — Automatic `slices` for quadrics** — `min(50, floor(3 + 6·sqrt(zmax)))`
  over the clip bounds corners; plane 1; hemisphere `floor(5.5 + 11·r/radius)`.
  [SSOL] See [format: quadrics](solstice-format.md#quadrics-common-rules).
- **Q5 — Relative STL / PPM paths** — Solstice passes them verbatim to the
  loaders, so they are relative to its CWD. The tool resolves them from a
  user-chosen *run folder* standing for the CWD, with no file-name fallback.
  Default: the YAML file's folder (maintainer's decision).
- **Q13 — Number syntax** — see [format: YAML dialect](solstice-format.md#yaml-dialect). `solparser.c` reads reals with rsys
  `cstr_to_double` (`strtod` on the libyaml scalar text, then only spaces or
  tabs) and integers with `cstr_to_long` (`strtol` base 10, same trailing
  check, `ERANGE` rejected). [RSYS `src/cstr.h`] So `1e3`, `.5`, `5.`, `0x10`,
  `inf`, `nan` are valid reals; `1_000` and `1:30` are not; `017` is the
  integer 17 and `1e3` or `1.0` are not integers. The forms accept a safe
  subset (plain decimals the `yaml` library reads alike, integers without
  fraction or exponent). The tool reads parameters the same way
  (`src/yaml/numbers.ts`), never through the `yaml` library's typing.
- **Q14 — `inf` and `nan` as parameter values** — `parse_real`
  (`src/parser/solparser.c`) checks only `*dst < lower_bound || *dst >
  upper_bound` after `cstr_to_double`, and its callers use finite bounds
  (`±DBL_MAX` at the widest). So `inf` (and an overflow such as `1e999`) is
  rejected, but `nan` passes both comparisons: Solstice accepts `radius: nan`
  silently. [PARSER] The tool is deliberately stricter and reports `nan` as an
  error too (a NaN parameter only produces garbage downstream).
- **Q15 — `virtual: {}`** — rejected. `parse_material_virtual`
  (`solparser_material.c` at the pinned commit) requires a scalar node whose
  text is empty ("virtual materials can have a null scalar value only"). Only
  `virtual:` and `virtual: ""` pass; `{}`, `~` and `null` (libyaml does not
  type them) are errors, in the tool too (`readMaterial`).
- **Q8 — Pivot nesting rule** — direct child only, in practice. [ANIM]
  `solstice-anim` `073ae90`: `sanim_node_add_child` (l.891) refuses a pivot
  child when `is_after_pivot(father)`, which walks every ancestor (l.48-55),
  so the library's intent is "any descendant". But `create_node`
  (`solstice` `bad949d`, `solstice_entity.c`) creates the pivot node first
  (l.329) and attaches each child's subtree only once it is built
  (l.417-432): a pivot sees only its direct parent, and a subtree root that
  is not a pivot passes. See [format: D15](solstice-format.md#divergences-between-man5-and-the-code).
  Tests: `tests/structure-diagnostics.test.ts`.
- **Q16 — Empty spectrum list** — an error. The parser accepts `[]`, but
  every parsed spectrum goes through `solstice_create_scaled_ssol_spectrum`
  (`solstice` `bad949d`, `solstice_spectrum.c` l.73), and
  `ssol_spectrum_setup` starts with
  `if(!spectrum || !nwlens || !get) { res = RES_BAD_ARG; … }`
  (`solstice-solver` `fb1b04c`, `ssol_spectrum.c` l.179). Test:
  `tests/contents-diagnostics.test.ts`.
