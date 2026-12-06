# Open questions

Conventions we must not guess. Each entry: question, evidence so far, how to
close it, and where the code carries a `TODO(verify)`. Close an entry by
moving it to **Resolved** with the evidence (Solstice run, source line, test).

The fastest way to close most of them is a running Solstice: build a minimal
YAML in `tests/fixtures/verify/`, run `solstice -g format=obj -D<az>,<el> -o out.obj scene.yaml`
and compare the OBJ to our meshes (see `.claude/skills/verify-geometry`).

## Open

### Q1 — Transform composition order
- [MAN5] `p' = Rx·Ry·Rz·(T + p)`.
- Code ([RSYS] `d33_rotation`, `solstice_object.c`, [ANIM] `d34_muld34`):
  `p' = Rx·Ry·Rz·p + T`, rotation matrix built in XYZ order with `Rz`
  applied first to the point.
- Decision: implement the code's version. Close with a cuboid
  `translation: [10,0,0], rotation: [0,0,90]` dumped with `solstice -g`:
  code version → centre at (10,0,0); man page version → centre at (0,10,0).

### Q3 — Clip details
- Frame: local {X,Y} of the shape before transform — stated in [MAN5], to
  confirm visually on a transformed parabol.
- Behaviour of a leading `SUB` (no prior `AND`), and of an `AND` with a
  contour fully outside.
- Required vertex winding (none documented).
- Circle discretisation phase (first vertex at angle 0?).

### Q4 — Atmosphere extinction unit/range
Prose: m⁻¹. Grammar and parser: bounded to `[0, 1]`. Is the bound a
deliberate sanity limit or a copy-paste from reflectivity? Ask upstream.

### Q5 — Relative STL / PPM paths
Passed verbatim to the loaders → relative to the CWD of `solstice`, not the
YAML file. The tool follows Solstice: it resolves against a user-chosen *run
folder* that stands for the CWD (default: the folder the user opened), with
no file-name fallback. Open point: is the opened folder the right default, or
do users mostly run Solstice from the YAML's folder?

### Q6 — `primary` semantics beyond validation
Required iff the entity holds a geometry. The parser carries a FIXME about a
future `NONE/FRONT/BACK/FRONT_AND_BACK` qualifier. Visual cue only in the tool
(e.g. a badge); no geometric effect.

### Q7 — `hyperboloid_image_focals` anchors
Parser sets the anchor to `(0, 0, image)` and ignores `real` (beyond
validation). Is the intended use "the image focal point of a hyperbol defined
in the same entity"? Confirm with the beam-down example (`yaml/beam_down.yaml`
upstream).

### Q8 — Pivot nesting rule
"A pivot cannot be the child of another pivot": direct child only, or any
descendant? Check `solparser.c` / [ANIM].

### Q9 — Automatic `slices` for quadrics
Formula used when `slices` is unset (parabol, hyperbol, parabolic-cylinder;
hemisphere default). Lives in Solstice-Solver. Only matters for comparing
meshes vertex-for-vertex.

### Q10 — STL binary support
[MAN5] says ASCII. Does Star-STL also accept binary? The viewer can load both
anyway; the validator should warn on binary if Solstice rejects it.

### Q11 — Multi-document streams
The upstream parser tests use multi-document files (`---`). Does `solstice`
read only the first document? The tool loads the first document and warns.

### Q12 — YAML merge keys and tags
Does Solstice resolve `<<:` merge keys or explicit tags (`!!float`)? libyaml
does not implement merge keys; likely rejected as an unknown key.

## Resolved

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
