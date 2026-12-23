# Solstice input format — reference

This is the project's reference for the Solstice solar plant description
format. **Every validation rule, mesher and form in this repository must cite a
section of this file** (e.g. `spec: solstice-format.md#cylinder`).

## Sources

| Ref | Source | Version checked |
|---|---|---|
| **[MAN5]** | `solstice-input(5)` man page — `doc/solstice-input.5` in <https://gitlab.com/meso-star/solstice> | commit `bad949dd`, 2026-09-07 |
| **[MAN1]** | `solstice(1)` man page — `doc/solstice.1.in`, same repository | same commit |
| **[PARSER]** | Reference parser — `src/parser/solparser*.c`, same repository | same commit |
| **[ANIM]** | Entity transforms and pivots — `src/sanim_node.c` in <https://gitlab.com/meso-star/solstice-anim> | commit `073ae90`, 2026-09-07 |
| **[S3DUT]** | Mesh generators for cuboid, cylinder, sphere — `src/s3dut_*.c` in <https://gitlab.com/meso-star/star-3dut> | `master`, 2026-12 |
| **[SSOL]** | Quadric meshing and clipping — `src/ssol_shape.c`; spectra — `src/ssol_spectrum.c` in <https://gitlab.com/meso-star/solstice-solver> | commit `fb1b04c`, 2026-09-07 |
| **[SCPR]** | Polygon clipping of meshes (wraps Clipper2) — `src/scpr_mesh.c`, `src/scpr_device.c` in <https://gitlab.com/meso-star/star-cpr> | commit `8f201ed`, 2024-09-11 |
| **[RSYS]** | Matrix helpers — `src/real33.h`; number parsing — `src/cstr.h` (`cstr_to_double`, `cstr_to_long`); PPM images — `src/image.c` in <https://gitlab.com/vaplv/rsys> (column-major storage) | `master`, 2026-12 |

Where the man page and the code disagree, the divergence is listed in
[Divergences](#divergences-between-man5-and-the-code) and tracked in
[`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md). The **code is authoritative** for what
Solstice actually accepts; the man page for intent. Anything not yet confirmed
by running Solstice is marked **TODO(verify)**.

### Units

Lengths are free (consistent with the scene, usually metres); angles in
**degrees**; DNI in W/m²; wavelengths in µm in the man page examples.

| Unit | Parameters |
| --- | --- |
| W/m² | `dni` |
| ° | `half_angle`, `std_dev`, `rotation` |
| µm | `wavelength` |
| length | `size`, `height`, `radius`, `focal`, `real`, `image`, `center`, `vertices`, `translation`, `position`, `ref_point`, `spacing`, `thickness` |

Every other parameter has no unit here. The two `extinction` have none
either: the man page gives m⁻¹ for the atmosphere, which its bounds put in
doubt (D6), and nothing for a medium.

---

## YAML dialect

- **YAML 1.1** (Solstice uses libyaml). All YAML features are allowed: flow
  ("compact") notation, anchors `&name`, aliases `*name`. [MAN5 DESCRIPTION]
- Aliases are the *only* reuse mechanism: templates, shared geometries,
  materials, media and spectra are referenced with `*name`.
- An anchor name is made of ASCII letters, digits, `_` and `-`: libyaml stops
  at any other character (`IS_ALPHA` in `yaml_parser_scan_anchor`,
  `scanner.c`, read in the 0.1.7 sources). `*name` is the last `&name` before
  it, so the tool never gives a name twice.
- **Duplicate keys are rejected** by the parser at every level ("… is already
  defined"). [PARSER]
- Unknown keys are rejected ("unknown … parameter"). [PARSER]
- Numbers are read from the scalar text: reals with `strtod`, integers with
  `strtol` base 10, only spaces or tabs allowed after (so `0x10`, `inf` are
  reals; `1e3` is not an integer; `017` is 17). Quoted scalars count by
  their text (`"2"` is 2). [PARSER, RSYS `cstr.h`] After parsing, only the
  bounds are checked (all finite): `inf` is rejected, `nan` passes them and is
  accepted (Q14; the tool rejects it too).
- Merge keys (`<<:`) are not mentioned anywhere — **TODO(verify)** whether
  libyaml/solparser resolve them (most likely *not*: libyaml does not
  implement merge keys).

## Top level

```
<solar-plant> ::= - <sun>
                  - <item>
                [ - <item> ... ]
                [ - <atmosphere> ]
<item>        ::= <entity> | <geometry> | <material> | <medium> | <spectrum> | <template>
```
[MAN5 GRAMMAR]

What the parser actually enforces [PARSER `solparser.c`, `solparser_sun.c`,
`solparser_atmosphere.c`]:

- The document is a **sequence of single-key mappings** ("expect only one
  key:value pair").
- **Exactly one `sun`** is required ("no sun definition", "a sun is already
  defined"); **at most one `atmosphere`**.
- **Order is not enforced**: the man page's own last example declares spectra
  and media *before* the sun. The tool must accept any order.
- `template` and `spectrum` items are **not parsed** until referenced by an
  alias ("deferred"). An unreferenced invalid template is therefore silently
  accepted by Solstice; the tool should still report it as a *warning*.
- Top-level `geometry`, `material`, `medium` are parsed (so they are
  validated) but only exist in the plant when an entity references them.

## Geometry

```
<geometry> ::= geometry:
                 - <object>
               [ - <object> ... ]
<object>   ::= <shape>
               <material>
             [ <transform> ]
```
A geometry is a list of objects. An object is a shape + a material + an
optional transform (relative to the owning entity). [MAN5 GRAMMAR]

A shape is defined in its own local frame; it cannot carry a transform by
itself. [MAN5 SHAPE]

### Shapes

Bounds use interval notation: `]0, INF)` means strictly positive.

#### cuboid
| Param | Type | Bounds | Default |
|---|---|---|---|
| `size` | real3 | each in `]0, INF)` | required |

Axis-aligned, **centred at the origin**. Front side faces outward. [MAN5 SHAPE / Triangular mesh]
8 vertices, 12 triangles (Star-3DUT `s3dut_create_cuboid`).

#### cylinder
| Param | Type | Bounds | Default |
|---|---|---|---|
| `height` | real | `]0, INF)` | required |
| `radius` | real | `]0, INF)` | required |
| `slices` | int | `[4, 4096]` | 16 |
| `stacks` | int | `[1, 4096]` | 1 |

Centred at the origin: **`z ∈ [-h/2, h/2]`** (Star-3DUT
`s3dut_create_cylinder` builds it with `-0.5·height … +0.5·height`). Top and
bottom capped with triangle fans, front faces outward. `slices` = divisions
around Z (first vertex on +X), `stacks` = along Z. Mesh:
`slices·(stacks+1) + 2` vertices, `2·slices·stacks + 2·slices` triangles.

#### sphere
| Param | Type | Bounds | Default |
|---|---|---|---|
| `radius` | real | `]0, INF)` | required |
| `slices` | int | `[4, 4096]` | 16 |
| `stacks` | int | `[2, 4096]` | `slices / 2` (integer division; 8 if `slices` unset) |

Centred at the origin, front faces outward. [MAN5, PARSER] UV sphere from
Star-3DUT: `slices·(stacks−1) + 2` vertices, `2·slices·(stacks−1)` triangles.

#### stl
| Param | Type | Bounds | Default |
|---|---|---|---|
| `path` | string | — | required |

- **ASCII STL only** per [MAN5]. **TODO(verify)** whether Star-STL also reads binary.
- **Front side = clockwise vertex order** (the opposite of the usual STL
  convention). [MAN5]
- The path is passed verbatim to the loader: a **relative path is resolved
  against the working directory of the `solstice` process, not the YAML
  file's directory**. [PARSER, `solstice_object.c`] The tool does the same
  with a *run folder* standing for that working directory: the user picks it
  among the opened folders (default: the YAML file's folder). No file-name
  fallback; absolute paths cannot be mapped to browser files and are reported.

#### Quadrics (common rules)

`hemisphere`, `hyperbol`, `parabol`, `parabolic-cylinder`, `plane` are
quadrics: an analytic surface clipped in its local **{X, Y} plane** by a list
of [polyclips](#clip). The **front side looks toward +Z**. Solstice meshes the
clipped surface as an acceleration proxy but computes exact positions and
normals analytically. [MAN5 SHAPE / Quadric]

Quadric parameterisation (used by normal maps):
`u = (x − lowerX)/(upperX − lowerX)`, `v = (y − lowerY)/(upperY − lowerY)`
with lower/upper the bounds of the clipped surface. [MAN5]

When `slices` is unset on `hyperbol`, `parabol`, `parabolic-cylinder`, it is
"automatically computed from the curvature". [MAN5] The solver computes
`slices = min(50, floor(3 + 6·sqrt(zmax)))` with `zmax` the larger of
`z(lower)` and `z(upper)`, the surface heights at the two corners of the
clip bounds; a `plane` uses 1, a `hemisphere` `floor(5.5 + 11·r/radius)`
with `r` the clip radius (below). [SSOL `priv_quadric_data_compute_slices_count`,
`hemisphere_compute_slices_count`]

**Meshing** [SSOL `ssol_punched_surface_setup`]: the solver builds a 2D
triangulated sheet, clips it with the polyclips, then lifts every vertex onto
the surface (`z = f(x, y)`) and applies the shape transform.
- Sheet of `plane`, `parabol`, `parabolic-cylinder`, `hyperbol`: a regular
  grid over the bounds of the **`AND` contours** (`SUB` contours are ignored).
  Cell side `δ = min(width, height) / slices`; `ceil(width/δ) × ceil(height/δ)`
  cells, the last row and column clamped to the upper bound; two triangles per
  cell. Empty or flat bounds (no `AND` contour, e.g. only `SUB`) fail with
  "infinite or null punched surface".
- Sheet of `hemisphere`: the Star-3DUT hemisphere mesh (`slices` × `slices`)
  projected on {X, Y}, of radius `r = min(radius, max |AND vertex|)` (`radius`
  when there is no clip or no `AND` contour). That radius must be positive:
  `AND` contours whose vertices all sit at the origin give an empty disc
  (the tool reports an error). [SSOL `build_triangulated_disk`]

- The smaller side of the AND bounds must exceed 1e-6, otherwise
  `build_triangulated_plane` fails (`eq_eps(size_min, 0, 1e-6)`). [SSOL]

The tool draws quadrics with this pipeline (`src/geometry/shapes/quadric.ts`).
For display it caps the grid at 100 000 **cells**, lowering `slices` as needed
(an info diagnostic says so; a hemisphere disc of `n` slices counts as `n²`
cells, about `2n²` triangles like a grid): with elongated bounds the cell count is
`slices² × long/short side`, e.g. 6.5 M cells for a 100 × 1 trough at 256
slices. Solstice itself has no cap.

#### plane
| Param | Type | Bounds | Default |
|---|---|---|---|
| `clip` | polyclip list | — | required |
| `slices` | int | `[1, 4096]` | 1 |

Surface `z = 0`, normal +Z. `slices` is the only quadric parameter allowed
down to 1, and always set (default 1). [PARSER `parse_plane`]

#### hemisphere
| Param | Type | Bounds | Default |
|---|---|---|---|
| `radius` | real | `]0, INF)` | required |
| `clip` | polyclip list | — | optional |
| `slices` | int | `[4, 4096]` | auto |

`x² + y² + (z − radius)² = radius²`, minimum at the origin (the bowl opens
toward +Z). `slices` = divisions of the disc sheet (below); unset (the parser
stores −1) means automatic. [PARSER `solparser_shape_hemisphere_init`]

#### parabol
| Param | Type | Bounds | Default |
|---|---|---|---|
| `focal` | real | `]0, INF)` | required |
| `clip` | polyclip list | — | required |
| `slices` | int | `[4, 4096]` | auto |

`x² + y² − 4·focal·z = 0`, i.e. `z = (x² + y²) / (4·focal)`; vertex at the
origin, focal point at `(0, 0, focal)`.

#### parabolic-cylinder
| Param | Type | Bounds | Default |
|---|---|---|---|
| `focal` | real | `]0, INF)` | required |
| `clip` | polyclip list | — | required |
| `slices` | int | `[4, 4096]` | auto |

`y² − 4·focal·z = 0`; generatrix along **X**, focal line at `z = focal`.

#### hyperbol
| Param | Type | Bounds | Default |
|---|---|---|---|
| `focals.real` | real | `]0, INF)` | required |
| `focals.image` | real | `]0, INF)` | required |
| `clip` | polyclip list | — | required |
| `slices` | int | `[4, 4096]` | auto |

```
(x² + y²)/a² − (z + z0 − g/2)²/b² + 1 = 0
g  = focals.real + focals.image
f  = focals.real / g
a² = g²(f − f²)
b  = g(f − 1/2)
z0 = |b| + g/2
```
Minimum at the origin. [MAN5] The anchor form
[`hyperboloid_image_focals`](#anchors) places the image focal point at
`(0, 0, focals.image)` in the entity frame. [PARSER]

### Clip

```
<polyclip-list>      ::= - <polyclip> [ - <polyclip> ... ]
<polyclip>           ::= operation: <AND|SUB>
                         <contour-descriptor>
<contour-descriptor> ::= circle: {radius, [center], [segments]}
                       | vertices: [ [x,y], [x,y], [x,y], ... ]
```

| Param | Type | Bounds | Default |
|---|---|---|---|
| `operation` | enum | `AND` \| `SUB` | required |
| `circle.radius` | real | `]0, INF)` | required |
| `circle.center` | real2 | — | `[0, 0]` |
| `circle.segments` | int | `[3, 4096]` | 64 |
| `vertices` | list of real2 | **≥ 3 vertices** (self-intersection not checked) | — |

- Contours are expressed in the shape's local **{X, Y}** plane (same frame as
  the quadric equation, before any transform). [MAN5 Clipping] The solver
  clips the 2D sheet before lifting and transforming it. [SSOL]
- `AND` keeps the part of the surface inside the contour; `SUB` removes it.
- Polyclips are applied **successively in declaration order**, each one to
  every triangle of the current sheet. [SSOL `clip_triangulated_sheet`]
- At most **16** polyclips per shape (`MAX_POLYCLIPS` in `src/solstice_object.c`,
  checked when building the scene, after parsing).
- A circle is the polygon of `segments` vertices
  `center + radius·(cos 2πi/n, sin 2πi/n)`, `i = 0…n−1`: first vertex on +X,
  counter-clockwise. (`get_circular`, `src/solstice_object.c`)
- Clipping uses Clipper2 with the **even-odd fill rule**, so the vertex
  winding does not matter and a self-intersecting polygon is filled
  even-odd. Coordinates are rounded to a 2⁻²⁰ grid (`llround(x·2²⁰)`, Star-CliPpeR
  precision 6) and must stay within ±2⁴⁰. [SCPR `scpr_mesh_clip`, `scpr_device_scale`]
  Clipped polygons of more than 3 vertices go through `float` before being
  triangulated (`register_paths`); the tool reproduces that rounding but not
  the triangulation itself (Star-Polygon vs earcut).
- The polygon is closed automatically (last → first). Self-intersection is
  not checked by Solstice: the tool warns.
- A leading `SUB` subtracts from the grid built over the `AND` bounds; a clip
  list made of `SUB` only has no `AND` bounds and fails (above), except for
  `hemisphere`.
- The tool ports this pipeline (`src/geometry/clip/`, ADR 0005), with the
  divergences D10 (holes inside one triangle) and D12 (range).

## Material

```
<material>         ::= material: <material-descriptor> | <double-sided-mtl>
<double-sided-mtl> ::= front: <material-descriptor>
                       back:  <material-descriptor>
```

`<mtl-data>` = a real **or** a spectrum data list.

A single `<material-descriptor>` applies to **both sides**: the parser
copies it to the back (`mtl2->back = mtl2->front`, [PARSER]
`solparser_material.c` l.647). So writing a descriptor as both `front` and
`back` does not change the material; the form's _sides_ switch relies on it.

| Descriptor | Params | Notes |
|---|---|---|
| `mirror` | `reflectivity`: mtl-data in `[0,1]` (req.); `slope_error`: mtl-data in `[0,1]` (req., enforced by [PARSER]); `microfacet`: `BECKMANN` (default) \| `PILLBOX`; `normal_map` | specular if `slope_error = 0`, glossy otherwise. |
| `matte` | `reflectivity`: mtl-data in `[0,1]` (req.); `normal_map` | Lambertian. |
| `dielectric` | `medium_i`, `medium_t`: medium-descriptor (req.); `normal_map` | Must be double-sided with inverted media for consistency. |
| `thin_dielectric` | `thickness`: real in `[0, INF)` (req.: `CHECK_PARAM` in [PARSER]); `medium_i`, `medium_t` (req.); `normal_map` | `medium_t` is the slab medium. |
| `virtual` | empty scalar only (`virtual:` or `virtual: ""`); `{}`, `~`, `null` are rejected ([PARSER], Q15) | Fully transparent; typically for receivers. |

### Normal map
`normal_map: {path: PATH}` — PPM (8 or 16 bits, ASCII or binary), normals in
tangent space, default `{0,0,1}`. Allowed on **every descriptor except
`virtual`** (grammar and prose agree). Only *meaningful* on `hemisphere`,
`hyperbol`, `parabol`, `plane`, `parabolic-cylinder` (mapped in {X,Y});
undefined behaviour on mesh shapes → tool warning, not error. Relative path
resolution: same as [stl](#stl). [MAN5 Normal map]
Solstice reads the image when it creates the material of an object
(`load_image`, `src/solstice_material.c`), so not for an unused material. The
reader is [RSYS] `image_read_ppm_stream` (`src/image.c`): `P3` or `P6`, then
width, height and maximum value in `[1, 65535]`, 8 bits per value up to 255,
else 16; words separated by spaces, tabs and newlines only (a CRLF file is
refused), `#` comments to the end of the line; the pixels of a `P6` start
after the line of the maximum value. Too few pixels, or a `P3` value above
255 (65535 in 16 bits), is an error. See also [D17](#divergences-between-man5-and-the-code).
The value is a mapping whose only key is `path`, required: anything else
is an error (`parse_image`, [PARSER] `solparser_image.c`).

### Medium
```
<medium>            ::= medium: <medium-descriptor>
<medium-descriptor> ::= refractive_index: <mtl-data>   # ]0, INF)
                        extinction:       <mtl-data>   # [0, INF)
```
Default surrounding medium: vacuum (`refractive_index: 1`, `extinction: 0`),
or the atmosphere's extinction if one is defined. A ray in medium A may only
meet interfaces whose `medium_i` is A — solstice-gui does not check this.

## Entity

```
<entity>        ::= entity: <entity-data>
<template>      ::= template: <entity-data>
<entity-data>   ::= name: STRING
                  [ <geometry-data> | <x_pivot> | <zx_pivot> ]
                  [ <anchors> ]
                  [ <transform> ]
                  [ <children> ]
<geometry-data> ::= primary: INTEGER   # in [0, 1]
                    <geometry>
<children>      ::= children: - <entity-data> [ - <entity-data> ... ]
```

Rules [MAN5 ENTITY, PARSER `solparser_entity.c`]:

- `name` is **required**; must not contain `.`, space or tab; must be unique
  among siblings; **`self` is reserved**.
- A template used as a child (`children: [*tmpl]`) is parsed with the
  parent's children table (`parse_children`, [PARSER `solparser_entity.c`]
  l.286), so its name must be unique among the children of every entity
  that uses it. Templates are not top-level siblings: the parser defers
  them (`solparser.c` l.163).
- The payload is **optional**: an entity may hold a geometry, an `x_pivot`, a
  `zx_pivot`, or **nothing** (a pure grouping node — used by every template
  instantiation example). At most one payload.
- `primary` is **required with `geometry` and forbidden otherwise**
  ("the entity primary parameter is invalid in this context").
- An entity cannot be among its own descendants (`&t … children: [*t]`):
  libyaml builds the loop, and `parse_children` → `parse_entity` follows it
  with no guard. The tool reports it as an error, or as a warning in a
  template that no entity uses, which is not read.
- Entity identifiers are dotted paths: `level0.level1.level2`.
- Only entities instantiate geometry into the plant.
- Child transforms are relative to the parent. Default transform = identity.
- A pivot cannot be the **direct** child of another pivot; deeper is
  accepted (D15). [ANIM] `sanim_node_add_child` refuses a pivot child when
  `is_after_pivot(father)` (l.891), which walks every ancestor (l.48-55).
  But Solstice builds the tree bottom-up: `create_node` creates the pivot
  node first (`solstice_entity.c` l.329), then builds each child's subtree
  and attaches it (l.417-432). When a pivot is attached, only its direct
  parent is linked, so only that parent is seen. When the subtree is later
  attached under a pivot, its root is not a pivot, so the check does not
  fire.

### Template
A top-level entity that does not exist in the plant. It is instantiated by
referencing it with a YAML alias in another entity's `children`
(`children: [*my-template]`). Each instantiation is a full copy. Inside a
template, `self` designates the (unknown) root entity name in anchor
identifiers: `self.level0.anchor0`.

### Anchors
```
<anchors>             ::= anchors: - <anchor-data> [ ... ]
<anchor-data>         ::= name: STRING
                          <position-descriptor>
<position-descriptor> ::= position: <real3>
                        | hyperboloid_image_focals: {real: REAL, image: REAL}
<anchor-identifier>   ::= <self|STRING>[.STRING ...].STRING
```
- `name` is required and must not contain `.`, space or tab
  (`parse_identifier_string`); unique within the entity
  (`anchor_register_name`). Unlike entity names, `self` is **not** reserved
  for anchors (the parser only checks entity names).
- Exactly one position descriptor: neither ("the anchor position description
  is missing") or both ("… is already defined") is an error, as is any other
  key ("unknown anchor parameter").
- `position` is in the entity frame, any finite real3.
- `hyperboloid_image_focals` sets the anchor position to `(0, 0, image)` in
  the entity frame; `real` is validated (`> 0`) but otherwise unused (Q7).
- Identifier: entity identifier + `.` + anchor name.
- Names are read with `parse_string`: any non-empty scalar, by its text
  (libyaml has no types), so `name: 2025` or `name: yes` are valid names
  "2025" and "yes"; `name: 1.0` is rejected for its `.`. The tool uses the
  scalar's source text, not its YAML 1.1 value, for every `string` parameter.
- Solstice stops at the first invalid anchor (`parse_anchors` → `goto error`)
  and the whole file fails to load; the tool lists every invalid anchor.
- [PARSER `solparser_entity.c` `parse_anchor`, `parse_anchors`, at bad949d]

The tool draws each valid anchor of an instantiated entity (template anchors
through their instances) as a marker of constant screen size, selectable in
the 3D view and in the tree. Markers are drawn on top of the geometry, so a
click on a surface selects an anchor behind it when the ray crosses one.

### Pivots
```
<x_pivot>  ::= x_pivot:
                 <target>
               [ ref_point: <real3> ]      # default [0,0,0]
<zx_pivot> ::= zx_pivot:
                 <target>
               [ spacing: REAL ]           # [0, INF), default 0
               [ ref_point: <real3> ]      # default [0,0,0]
<target>   ::= target:
                 anchor: <anchor-identifier>
               | direction: <real3>
               | position: <real3>
               | sun: <sun-descriptor>     # usually an alias: {sun: *sun}
```
- `x_pivot`: rotation about local **+X**; aims so that a specular reflection at
  `ref_point` with **+Z** as local normal hits the target.
- `zx_pivot`: rotation about local **+Z**, then **+X** of the rotated frame;
  `spacing` is a translation along **+Y** applied after the first rotation;
  the reflecting normal is local **+Y**. [MAN5 Pivot]
- `ref_point` is expressed in the frame of the pivot's children.
- `position` and `direction` are in **world** coordinates.
- `sun` target: `parse_target` calls `parse_sun` on the value, which accepts
  only the node already registered as the sun ("a sun is already defined"
  otherwise). So it must be an alias to the top-level sun:
  `target: {sun: *sun}`. An inline sun descriptor next to a top-level sun is a
  second sun; with no top-level sun, it *is* the sun (no "no sun definition").
  The tool counts the suns that way: distinct nodes among top-level `sun`
  values and the `sun` targets of read entities (not of unused templates).
  [PARSER `solparser_pivot.c`, `solparser_sun.c`, `test_ko_0.yaml`]
- Code: `pivot = Rx(angleX)·[0, spacing, 0]` composed with `Rz(angleZ)` on the
  left, i.e. `Pzx = Rz · Tspacing·Rx`. [ANIM `get_ZXpivot_transform`]

#### Anchor targets
`target: {anchor: …}` names an anchor by its identifier
([PARSER] `solparser_find_anchor`): split on `.`, empty parts skipped
(`strtok`); the last part is the anchor's name, the others a path of entity
names from a top-level entity. An identifier that resolves to nothing is an
error, "undefined anchor".
- **Without `self.`**, it is resolved when the pivot is read
  (`parse_anchor_alias`, [PARSER] `solparser_pivot.c`). An entity is
  registered once it is read (`entity_register_name` at the end of
  `parse_entity`), so only the top-level entities **above** the pivot's
  top-level entity are found: not one below, nor the enclosing one.
- **With `self.`**, it is resolved once the enclosing top-level entity is
  read (`flush_deferred_target_aliases`, [PARSER] `solparser.c`), `self`
  standing for that entity's name: each instance of a template finds its own
  anchors.
- The anchor must not move with a pivot: [ANIM] `pivot_solve_*_point`
  return `RES_BAD_ARG` when the target is under a pivot (`is_after_pivot`:
  the anchor's entity or one of its ancestors holds a pivot), and Solstice
  stops ("Could not setup the initial position of the entities").
- `self.` on a `zx_pivot`: see D16.

#### Solving
Solstice orients every pivot from the sun direction, parents first
([ANIM] `visit_tree`): once when it loads the scene, with a sun at the zenith
(`dummy_sun_dir = (0, 0, −1)`, `solstice_entity.c` l.457, 497), and for each
`-D` direction (`solstice.c` l.823). A pivot it cannot orient stops the run.
Everything is expressed in the pivot's frame before its own rotation
(`node_get_transform(node, 0)`): `in` is the sunlight's direction, the
target a direction, or a point (`position`, the anchor's world position).
[ANIM] `sanim_node.c` at solstice-anim 073ae90:

| | `x_pivot` (normal +Z, about X: solved in the YZ plane) | `zx_pivot` (normal +Y) |
| --- | --- | --- |
| `sun` | normal = −`in` | normal = −`in` |
| `direction` | normal = bisector of `out` and −`in` | same, in 3D |
| `position`, `anchor` | normal = bisector of (target − rotated `ref_point`) and −`in`, by a damped fixed point (≤ 11 steps, stop below 1e-7 rad) | same, `ref_point` + (0, `spacing`, 0) rotated |
| angles | `atan2(ref × n, ref · n)` about X | `angleX = asin(n.z)`, `angleZ = atan2(−n.x, n.y)` |

Failures (`RES_BAD_ARG`): for an `x_pivot`, `in`, the target direction, or
target − `ref_point`, projecting on YZ with a length below 0.05
(`MIN_2D_PROJ`); a target point no farther than `ref_point` from the centre
of rotation (in the YZ plane for an `x_pivot`); a bisector shorter than 1e-4
("tangent rays": the target straight along the sunlight). A `direction` of
`[0, 0, 0]` does not normalise: the pivot node is not created
(`copy_and_normalise_pivot_data`).

The tool draws the pivots oriented for the sun direction set in the 3D view
(or by the host page, [EMBEDDING](EMBEDDING.md)), at rest until it is set,
and reports the failures of both solves. For each oriented pivot it draws the
sunlight reaching the turned `ref_point`, the reference normal, the specular
reflection of that ray, and the target point if there is one. This is the
solver's geometry, not a simulation: no shadow, blocking or slope error, and
the children's own surfaces and materials are not looked at. The reflected ray
is as long as the distance to the target point, so the ray of an `x_pivot`,
solved in its YZ plane only, visibly misses a target off that plane.

## Transform

```
<transform> ::= transform:
                  translation: <real3>
                  rotation:    <real3>    # degrees about X, Y, Z
```
Both keys are **optional** in practice (each defaults to zero). [PARSER]

[MAN5] states `p' = Rx·Ry·Rz·(T + p)`. **The code does something else**:

- `R = Rx(rx)·Ry(ry)·Rz(rz)` — confirmed by the RSys `d33_rotation` matrix
  (column-major), with the standard right-handed matrices printed in [MAN5].
- The 3×4 affine is stored as `[R | T]` and applied as **`p' = R·p + T`**
  (rotate in the local frame, then translate). [RSYS, `solstice_object.c`,
  ANIM `d34_muld34`]
- Entity chain: `world = M_parent · [R|T]_entity · P_pivot` (pivot rotation
  applied innermost, after the entity's own transform). [ANIM `node_get_own_transform`]
- Object transform inside a geometry: applied to the shape before the entity
  transform: `p_world = M_entity · [R|T]_object · p_shape`.

**Project convention:** `p' = Rx·Ry·Rz·p + T`, the code's version,
confirmed with a `solstice -g format=obj` dump (OPEN_QUESTIONS Q1, resolved):
the man page's `Rx·Ry·Rz·(T + p)` does not match Solstice's output.

## Sun

```
<sun>       ::= sun:
                  dni: REAL               # ]0, INF), W/m²
                [ spectrum: <spectrum-data-list> ]   # default: SMARTS 0.28–4 µm
                [ <sun-shape> ]           # default: Dirac (point source)
<sun-shape> ::= pillbox:  {half_angle: REAL}   # ]0, 90] degrees (typ. 0.2664)
              | gaussian: {std_dev: REAL}      # ]0, 90] degrees in [PARSER] (D13; [MAN5]: ]0, INF)), typ. 0.2
              | buie:     {csr: REAL}          # [1e-6, 0.849]
```
- **The sun direction is not in the file.** It is given on the command line:
  `solstice -D azimuth,elevation` (degrees). [MAN1]
- Convention [MAN1]: right-handed, **Z up**; azimuth counter-clockwise from
  **+X**; elevation 0 in the XY plane, 90 at zenith. The resulting vector is
  the **direction of propagation** of sunlight:
  `d = −(cos el·cos az, cos el·sin az, sin el)`.
  Checks: `-D0,0 → (−1,0,0)`, `-D90,0 → (0,−1,0)`, `-Daz,90 → (0,0,−1)`.
  Bounds: azimuth in **[0, 360[**, elevation in **[0, 90]**, refused
  otherwise ([MAN1]; `solstice_args.c` l.175, l.182); the vector is
  computed in `solstice.c` l.323–325. The tool's control follows both.
- `dni` can be overridden on the command line.

## Atmosphere
```
<atmosphere> ::= atmosphere:
                   extinction: <mtl-data>
```
Extinction coefficient in **m⁻¹** (prose). The parser **enforces `[0, 1]`**
(`parse_mtl_data(..., 0, 1, ...)`), which bounds a physical coefficient
oddly (OPEN_QUESTIONS Q4). The tool validates `[0, 1]` like Solstice. Only
applied after the first reflector.

## Spectrum
```
<spectrum>           ::= spectrum: <spectrum-data-list>
<spectrum-data-list> ::= - {wavelength: REAL, data: REAL} [ ... ]   # [MAN5]: both [0, INF)
```
- `wavelength` is in **]0, INF)** in [PARSER] (`parse_real(…, nextafter(0,
  DBL_MAX), DBL_MAX, …)` in `solparser_spectrum.c`): D14. `data` is in
  [0, INF) for a spectrum, and takes the bounds of its use for an
  `<mtl-data>` list (a reflectivity in [0, 1]).
- **Any order**: the parser sorts the items by wavelength (`qsort`), then
  rejects a wavelength given twice ("duplicated spectrum entry for the
  wavelength %g"). [PARSER `solparser_spectrum.c`]
- **Empty list `[]`**: the grammar's `[ ... ]` reads "one or more".
  `parse_spectrum` sets no minimum count, so the parser accepts `[]`, but the
  run fails. Every parsed spectrum (sun `spectrum`, `<mtl-data>` of a
  material or of the atmosphere) goes through
  `solstice_create_scaled_ssol_spectrum` (`solstice_spectrum.c` l.73), whose
  `ssol_spectrum_setup` starts with
  `if(!spectrum || !nwlens || !get) { res = RES_BAD_ARG; … }`
  ([SSOL] `ssol_spectrum.c` l.179). The tool reports an empty list as an
  error (Q16, resolved). The form writes one only as a new top-level spectrum,
  reported until its points are pasted.

## Front side and winding (for the viewer)

Solstice's front side is the side from which a triangle's vertices appear
**clockwise** ([MAN5] for STL; Star-3DUT generates its meshes with
`cw_out = 1` so that cuboid, cylinder and sphere front-face outward). three.js
uses the opposite rule, so the viewer renders Solstice's front side with
`BackSide` materials and vice versa. "Tint back faces" in the viewer shows
which side Solstice considers the back: an STL written with the usual
counter-clockwise order appears tinted from outside.

## Coordinate system summary (for the viewer)

- Right-handed, **Z up** (sun elevation, cylinder axis, quadric front side).
  three.js is Y-up by default: the scene sets `camera.up = (0,0,1)` and
  puts the grid in the XY plane instead of rotating the content.

---

## Divergences between [MAN5] and the code

| # | Topic | [MAN5] says | Code / other source says | Tool behaviour |
|---|---|---|---|---|
| D1 | Transform composition | `p' = Rx·Ry·Rz·(T + p)` | `p' = Rx·Ry·Rz·p + T` | follow the code, TODO(verify) |
| D2 | Entity payload | grammar shows it optional; summaries often say "exactly one" | optional: empty grouping entities are valid | optional, at most one |
| D3 | `primary` | listed with geometry | required iff geometry, forbidden otherwise | error both ways |
| D4 | Examples use `child:`, `anchor:`, `pivot: {x_pivot: …}`, `ref_point: {0, 0, 0}` (ENTITY and Anchor sections) | — | parser only knows `children`, `anchors`, `x_pivot`/`zx_pivot` directly; `{0, 0, 0}` is a mapping, not a list | treat as man page typos; error with a hint |
| D5 | Top-level order | sun first, atmosphere last | any order; exactly one sun, ≤ 1 atmosphere | any order |
| D6 | Atmosphere extinction | `[0, 1]` (grammar) vs m⁻¹ (prose) | parser enforces `[0, 1]` | validate `[0, 1]`; unit question stays open |
| D7 | STL / PPM relative paths | not specified | relative to the process CWD | resolve against a user-chosen run folder (stands for the CWD; default: the YAML's folder) |
| D8 | Cuboid size bound | `]0, INF]^3` | — | `]0, INF)` |
| D9 | Normal map on `matte` | grammar allows it | — | allow |
| D10 | Hole inside one grid triangle | — | [SCPR] `register_paths` triangulates each Clipper output path on its own: for a hole inside one triangle of the sheet (a `SUB` contour, or the even-odd hole of a contour crossing itself, `AND` included; it may touch the triangle's side at a point), the outer triangle is kept and the hole path is triangulated as a filled polygon, so the area is **covered twice** (a 3-vertex hole with reversed orientation). Rays hit the surface there: **the hole does not exist in Solstice** | draw the hole and **warn** that Solstice does not cut it (raise `slices`). Under the display cap the drawn grid is coarser than the solver's and not nested in it, so the check clips the solver's own triangles instead, only those that can hold a hole: where the contour starts and where it meets itself (`solverD10`). It is exact unless an earlier polyclip re-triangulated that triangle; then, for a contour with hundreds of crossings, and for every `SUB` or self-crossing contour of a capped hemisphere disc, an info says it cannot be checked |
| D11 | Polyclip that is not a mapping | — | [PARSER] `parse_polyclip` logs an error but returns success | error |
| D12 | Clip coordinate range | — | [SCPR] accepts up to ±2⁴⁰ | the tool clips up to ±2³³ (clipper2-ts uses JS numbers, safe to 2⁵³ once scaled by 2²⁰); beyond, it warns and does not draw |
| D13 | Gaussian sun `std_dev` | `]0, INF)` | [PARSER] `solparser_sun.c` reads it with `parse_real(…, nextafter(0, 1), 90, …)`: `]0, 90]` | follow the parser: `]0, 90]` |
| D14 | Spectrum `wavelength` | `[0, INF)` | [PARSER] `solparser_spectrum.c` reads it with `parse_real(…, nextafter(0, DBL_MAX), DBL_MAX, …)`: `]0, INF)` | follow the parser: `]0, INF)` |
| D15 | Pivot under a pivot | "a pivot cannot be the child of another pivot" | [ANIM] `is_after_pivot` checks every ancestor, but Solstice builds the tree bottom-up, so only a **direct** pivot child is refused (see [Entity](#entity)) | follow Solstice: report a direct pivot child only |
| D16 | `self.` anchor target on a `zx_pivot` | — | [PARSER] `flush_deferred_target_aliases` stores every deferred `self.` target into `x_pivots[i]`, `i` being the pivot's index among the `zx_pivot`s: the `zx_pivot`'s own target is never set, and an `x_pivot`'s target is overwritten (or memory past the list written). Solstice then looks up an anchor that does not exist (`get_anchor_node`) and aims at an unattached node | **warn**, and draw the pivot aiming at the written anchor. TODO(verify): Q17 |
| D17 | PPM details | "PPM (8 or 16 bits, ASCII or binary)" | [RSYS] `src/image.c`: 16-bit binary values are read with `fread` in the machine's byte order, while PPM stores the high byte first; the maximum value only chooses between 8 and 16 bits, and `load_image` divides by 255 or 65535 whatever it is; a line is read 511 characters at a time, so a number across the cut is read as two | **warn** in the three cases |
