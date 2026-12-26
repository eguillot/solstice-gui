// Writes examples/odeillo.yaml, the 1 MW solar furnace of Odeillo:
//   node scripts/odeillo.ts
// Figures and method, cited below as:
//   [plan]    field plan, PROMES-CNRS, https://zenodo.org/records/8005925
//   [annex]   F. Hénault, thesis, 1987, annex IV (pages 451 to 461),
//             http://francois.henault.free.fr/odeillo/these/annexes.pdf
//   [page]    F. Hénault, http://francois.henault.free.fr/odeillo/odeillo.htm
//   [promes]  PROMES-CNRS, 2026: size and layout of the heliostats' facets,
//             focus building and doors; the documents behind are not public
// World frame: X east, Y north, Z up, origin at the focus.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FOCAL = 18; // [plan], [annex]

// --- Concentrator ------------------------------------------------------------
// Frame of [annex]: s north from the vertex, w west, z up; the paraboloid is
// s = (w² + z²) / 4f. The west half is built, the east half is its mirror image.
interface Point {
  s: number;
  w: number;
  z: number;
}

const FRAME = 0.49; // steel frame of a facet [annex]
const JOINT = 0.005; // the 48.5 cm mirror on its 49 cm frame [annex]
const COLUMNS = 5; // facets across a panel [annex]
const TIER_HEIGHT = 5; // [annex]

/** Table I of [annex]: base (m), panels of a half tier, gap between panels (m). */
const TIERS = [
  { base: -13, panels: 10, gap: 0.037 },
  { base: -8, panels: 11, gap: 0.026 },
  { base: -3, panels: 11, gap: 0.025 },
  { base: 2, panels: 12, gap: 0.028 },
  { base: 7, panels: 12, gap: 0.027 },
  { base: 12, panels: 11, gap: 0.025 },
  { base: 17, panels: 10, gap: 0.022 },
  { base: 22, panels: 7, gap: 0.02 },
];

/** The three lower tiers have no panel against the axis (figure 6 of [annex]). */
const FIRST_FULL_TIER = 3;

/** Facets left out, in the shadow of the focus building: read on figure 6 of [annex]. */
const inShadow = (w: number, z: number) => w < 3.95 && z > -5.2 && z < 3.5;

const onParaboloid = (w: number, z: number): Point => ({ s: (w * w + z * z) / (4 * FOCAL), w, z });
const distance = (a: Point, b: Point) => Math.hypot(a.s - b.s, a.w - b.w, a.z - b.z);

/** The root of an increasing function between two bounds. */
function solve(f: (x: number) => number, low: number, high: number): number {
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (f(mid) < 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** The point at a distance from `from` on the horizontal section, west (+1) or east (−1) (A4-1). */
function along(from: Point, length: number, side: 1 | -1): Point {
  const at = (d: number) => onParaboloid(from.w + side * d, from.z);
  return at(solve((d) => distance(from, at(d)) - length, 0, length));
}

/** The point `dz` above `from`, square to the horizontal chord that ends there (A4-3, A4-5). */
function above(from: Point, chordStart: Point, dz: number): Point {
  const b = 2 * from.w + (16 * FOCAL * FOCAL) / (from.w + chordStart.w);
  const c = dz * (dz + 2 * from.z);
  const dw = (-2 * c) / (b + Math.sqrt(b * b - 4 * c)); // the small root
  return onParaboloid(from.w + dw, from.z + dz);
}

export interface Facet {
  row: number;
  column: number;
  centre: Point;
  width: number;
  height: number;
}

export interface Panel {
  tier: number;
  /** Rank from the axis, 1 being against it. */
  rank: number;
  facets: Facet[];
}

/** The point at height z on the side of a panel, a line through its corners from the bottom. */
function edgeAt(edge: readonly Point[], bottom: Point, z: number): Point {
  let [a, b] = [bottom, bottom];
  for (const p of edge) {
    if (p.z <= bottom.z) continue;
    [a, b] = [b, p];
    if (p.z >= z) break;
  }
  return onParaboloid(a.w + ((b.w - a.w) * (z - a.z)) / (b.z - a.z), z);
}

function buildTier({ base, panels, gap }: (typeof TIERS)[number], tier: number): Panel[] {
  const top = base + TIER_HEIGHT;
  const last = tier === TIERS.length - 1;
  const skipped = tier < FIRST_FULL_TIER ? 1 : 0;
  const result: Panel[] = [];
  // The first panel leans on the vertical plane of the axis.
  let bottom = onParaboloid(0, base);
  let neighbour = [bottom, onParaboloid(0, top)];
  let space = 0;
  for (let rank = 1; rank <= panels + skipped; rank++) {
    let corner = space ? along(bottom, space, 1) : bottom;
    for (let i = 0; i < COLUMNS; i++) corner = along(corner, FRAME, 1);
    const edge = [corner];
    const start = corner;
    const facets: Facet[] = [];
    for (let row = 1; corner.z < top - 0.03; row++) {
      const from = corner;
      const chordStart = along(from, FRAME, -1);
      const full = solve((dz) => distance(from, above(from, chordStart, dz)) - FRAME, 0, FRAME);
      // The tier above hides the end of the last row; nothing hides the top tier.
      const next = above(from, chordStart, last ? full : Math.min(full, top - from.z));
      const height = distance(from, next);
      let [low, high] = [from, next];
      for (let column = COLUMNS; column >= 1; column--) {
        // The first column is cut where the panel would cover its neighbour.
        const room = Math.min(
          ...[low, high].map((p) => distance(p, edgeAt(neighbour, bottom, p.z)) - space),
        );
        const width = column > 1 ? FRAME : Math.min(FRAME, room);
        const [lowEast, highEast] = [along(low, width, -1), along(high, width, -1)];
        const corners = [low, high, lowEast, highEast];
        const mean = (key: 'w' | 'z') => corners.reduce((sum, p) => sum + p[key], 0) / 4;
        const centre = onParaboloid(mean('w'), mean('z'));
        if (!inShadow(centre.w, centre.z)) facets.push({ row, column, centre, width, height });
        [low, high] = [lowEast, highEast];
      }
      corner = next;
      edge.push(next);
    }
    if (rank > skipped) result.push({ tier, rank, facets });
    neighbour = edge;
    bottom = start;
    space = gap;
  }
  return result;
}

/** The west half, in the order of the panel numbers of [annex] (1 to 84). */
export const buildConcentrator = (): Panel[] => TIERS.flatMap(buildTier);

export type Vector = readonly [number, number, number];
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vector): Vector => {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

/** Position and Solstice angles (R = Rx·Ry·Rz) of a facet whose local X is horizontal. */
function pose(centre: Point, side: 1 | -1): { translation: Vector; rotation: Vector } {
  const x = -side * centre.w;
  const { s, z } = centre;
  // Normal of the paraboloid, toward the axis: gradient of s − (w² + z²) / 4f.
  const normal = unit([-x / (2 * FOCAL), 1, -z / (2 * FOCAL)]);
  const right = unit(cross([0, 0, 1], normal));
  const up = cross(normal, right);
  const degrees = (r: number) => (r * 180) / Math.PI;
  return {
    translation: [x, s - FOCAL, z],
    rotation: [
      degrees(Math.atan2(-normal[1], normal[2])),
      degrees(Math.asin(normal[0])),
      degrees(Math.atan2(-up[0], right[0])),
    ],
  };
}

// --- Heliostats --------------------------------------------------------------
const FIRST_ROW = 86.38; // focus to the mirrors of the first row [plan]
const OFFSET = 0.15; // rotation centre to mirror centre [plan]
const PITCH = 0.5; // 15 × 12 facets over 7.5 m × 6 m [page], [promes]
const MIRROR = 0.495; // facets of today, 0.5 m when built [promes]
const ACROSS = 15;
const DOWN = 12;

/** Rows of [plan] from the furnace: heliostats by number, from east to west. */
const ROWS = [
  [18, 16, 14, 12],
  [19, 17, 13, 11],
  [29, 27, 23, 21],
  [28, 26, 24, 22],
  [39, 37, 33, 31],
  [38, 36, 34, 32],
  [49, 47, 45, 43, 41],
  [48, 46, 44, 42],
  [59, 57, 55, 53, 51],
  [58, 56, 54, 52],
  [69, 67, 65, 63, 61],
  [68, 66, 64, 62],
  [77, 75, 73],
  [78, 76, 74, 72],
  [87, 85, 83],
  [86, 84],
];

export interface Heliostat {
  number: number;
  /** Centre of the mirrors at rest: vertical, facing south. */
  position: Vector;
}

export function buildHeliostats(): Heliostat[] {
  let north = FIRST_ROW;
  return ROWS.flatMap((row, i) => {
    // Two rows on each terrace, 17.5 m apart, then 10 m to the next terrace.
    if (i > 0) north += i % 2 ? 17.5 : 10;
    const height = -10.5 + 5 * Math.floor(i / 2);
    // The last digit gives the place across the field: 5 is on the axis.
    return row.map((number) => ({
      number,
      position: [((number % 10) - 5) * 6.25, north, height] as const,
    }));
  });
}

// --- Doors [promes] ----------------------------------------------------------
const LEAF = 2.34; // width of a leaf
const HINGE = 1.89; // from a hinge to the axis of the furnace

/** Half opening of the doors when the leaves are flat against the front, m. */
export const WIDE_OPEN = LEAF + HINGE;

/** Angle of the leaves, degrees, for a half opening between 0 and WIDE_OPEN, m. */
export const leafAngle = (halfOpening: number): number =>
  (Math.acos(Math.max(-1, (HINGE - halfOpening) / LEAF)) * 180) / Math.PI;

// --- YAML --------------------------------------------------------------------
export const format = (n: number, digits: number) => String(Number(n.toFixed(digits)) || 0);
export const vector = (v: readonly number[], digits: number) =>
  `[${v.map((n) => format(n, digits)).join(', ')}]`;

function rectangle(width: number, height: number): string {
  const [x, y] = [format(width / 2, 4), format(height / 2, 4)];
  return `[{operation: AND, vertices: [[-${x}, -${y}], [-${x}, ${y}], [${x}, ${y}], [${x}, -${y}]]}]`;
}

const HEADER = `# =============================================================================
# odeillo.yaml — the 1 MW solar furnace of Odeillo (France, PROMES-CNRS):
# 63 flat heliostats send the sunlight south, horizontally, to a fixed
# concentrator, a paraboloid of focal length 18 m, 54 m wide and 40 m high.
#
# Written by scripts/odeillo.ts of solstice-gui: change the script, not this file.
#   solstice -D 270,45 -n 100000 -R <receivers> odeillo.yaml
# Units: metres, degrees. Frame: right-handed, Z up; X east, Y north, origin at
# the focus. The sun must be in the south: azimuths from 180 to 360.
#
# Sources
# - Heliostats: field plan by Bruno Rivoire (PROMES-CNRS, about 2000), modified
#   in 2022, https://zenodo.org/records/8005925, CC BY 4.0: places, numbers, heights,
#   15 cm from the rotation centre to the mirrors.
#   15 x 12 facets of 495 mm on a pitch of 500 mm: PROMES-CNRS.
# - Concentrator: F. Hénault, thesis, Université Paris XI, 1987, annex IV,
#   http://francois.henault.free.fr/odeillo/these/annexes.pdf: tiers, panels
#   and facets rebuilt with the method given there, within about 10 cm of the
#   real widths, according to its author.
# - Reflectivities (0.80 and 0.78), and flatness of the heliostats' mirrors
#   (0.4 mrad, standard deviation measured by autocollimation, without the
#   canting of the facets): the same thesis, chapter II for the flatness.
#   Indicative only: they date from the 1980s, and perhaps half of the mirrors
#   have been replaced since, worn or broken (PROMES-CNRS).
# - Focus building and doors: figures of PROMES-CNRS, from the plans of the
#   project (1966), which may differ a little from what was built, and, for the
#   heights below the focus, a survey of the front (2015). Not public.
#
# Simplified or assumed
# - Each concentrator facet is a small paraboloid focused at its own distance
#   from the focus, rounded to 1 m. The real ones are flat mirrors bent by
#   screws. Cut facets are rounded down to 1 cm.
# - Slope error of the concentrator, 2 mrad: a stopgap, not a measurement.
#   Fitted so that the flux at the centre is about 10 MW/m2, the most the real
#   furnace reaches (PROMES-CNRS), for a DNI of 1000 W/m2. Without it:
#   about 20 MW/m2. It stands for several defects that cannot be told apart
#   without a measurement: curvature and canting of the facets of the
#   concentrator, and canting of the facets of the heliostats.
# - The real facets of the concentrator are rectangular, of about a dozen sizes
#   to follow the curvature, plus small ones at the top of each panel. Here,
#   7,488 of 9,326 are squares of 485 mm.
# - Focus building, in plain blocks: the front is flat, while the real one is
#   cut back by 40 cm on each side of the opening; the upper part has one
#   length, 17 m, while its lower floor is about 14 m long; the room of the
#   focus is 3 m wide, as its opening, while the real one is 4 m wide behind it.
# - Doors: their top, 3 m above the focus, is read on photographs; the shape of
#   the triangle is deduced from the closed leaves.
# - Building and doors reflect nothing.
# - The newer building around the foot is left out: the foot stops at its roof.
# - The support structure under the doors is left out: the simulation does not
#   need it.
# - No terraces, no pedestals, no laboratory behind the concentrator.
# =============================================================================
`;

export function odeilloYaml(): string {
  const geometries = new Map<string, string>();
  /** The shared geometry of a facet: its focal length, then its size in centimetres. */
  const facetGeometry = ({ centre, width, height }: Facet): string => {
    const focal = Math.round(FOCAL + centre.s);
    const cut = (length: number) =>
      length > FRAME - 1e-6 ? FRAME - JOINT : Math.floor((length - JOINT) * 100 + 1e-6) / 100;
    const [w, h] = [cut(width), cut(height)];
    const size = [w, h].map((n) => format(n * 1000, 0)).join('x');
    const name = `facet_f${focal}_${size}`;
    if (!geometries.has(name)) {
      geometries.set(
        name,
        `- geometry: &${name} [{material: *concentrator_mirror, parabol: {focal: ${focal}, clip: ${rectangle(w, h)}}}]`,
      );
    }
    return name;
  };

  const west = buildConcentrator();
  const half = (side: 1 | -1, tier: number) =>
    west
      .map((panel, i) => ({ panel, number: i + 1 + (side < 0 ? west.length : 0) }))
      .filter(({ panel }) => panel.tier === tier)
      .flatMap(({ panel, number }) => [
        `      - name: panel_${number}`,
        '        children:',
        ...panel.facets.map((facet) => {
          const { translation, rotation } = pose(facet.centre, side);
          return `        - {name: r${facet.row}c${facet.column}, primary: 0, transform: {translation: ${vector(translation, 4)}, rotation: ${vector(rotation, 4)}}, geometry: *${facetGeometry(facet)}}`;
        }),
      ]);
  const concentrator = TIERS.flatMap((_, tier) => [
    `    - name: tier_${tier + 1}`,
    '      children:',
    ...half(1, tier),
    ...half(-1, tier),
  ]);

  const mirrors: string[] = [];
  for (let row = 0; row < DOWN; row++) {
    for (let column = 0; column < ACROSS; column++) {
      const x = (column - (ACROSS - 1) / 2) * PITCH;
      const y = (row - (DOWN - 1) / 2) * PITCH;
      const plane = mirrors.length
        ? '*flat_facet'
        : `&flat_facet {clip: ${rectangle(MIRROR, MIRROR)}}`;
      mirrors.push(
        `  - {material: *heliostat_mirror, plane: ${plane}, transform: {translation: ${vector([x, y, 0], 2)}}}`,
      );
    }
  }

  // The rotation centre is behind the mirrors: north of them at rest.
  const heliostats = buildHeliostats().map(
    ({ number, position: [x, y, z] }) =>
      `- entity: {name: heliostat_${number}, transform: {translation: ${vector([x, y + OFFSET, z], 2)}}, children: [*heliostat]}`,
  );

  return `${HEADER}
- sun: {dni: 1000, pillbox: {half_angle: 0.2664}}

# --- Materials ---------------------------------------------------------------
- material: &heliostat_mirror
    front: {mirror: {reflectivity: 0.8, slope_error: 0.0004}}
    back: {matte: {reflectivity: 0.1}}
- material: &concentrator_mirror
    front: {mirror: {reflectivity: 0.78, slope_error: 0.002}}
    back: {matte: {reflectivity: 0.1}}
- material: &concrete {matte: {reflectivity: 0}}

# --- Focus building, open to the south at the focus --------------------------
- entity:
    name: focus_building
    primary: 0
    geometry:
    # Upper part, around the room of the focus: behind, sides, below, above
    - {material: *concrete, cuboid: {size: [7.6, 13, 9.55]}, transform: {translation: [0, 10.7, -1.375]}}
    - {material: *concrete, cuboid: {size: [2.3, 4, 9.55]}, transform: {translation: [-2.65, 2.2, -1.375]}}
    - {material: *concrete, cuboid: {size: [2.3, 4, 9.55]}, transform: {translation: [2.65, 2.2, -1.375]}}
    - {material: *concrete, cuboid: {size: [3, 4, 4.45]}, transform: {translation: [0, 2.2, -3.925]}}
    - {material: *concrete, cuboid: {size: [3, 4, 0.4]}, transform: {translation: [0, 2.2, 3.2]}}
    # Foot
    - {material: *concrete, cuboid: {size: [4.25, 10.25, 7.8]}, transform: {translation: [0, 8.725, -10.05]}}

# --- Doors: they control the power -------------------------------------------
# Two leaves of 2.34 m, hinged 1.89 m on each side of the axis of the furnace
# and 25 cm in front of the focus. Both open by the same amount.
# half_opening is the horizontal distance, in metres, from the axis (the plane
# x = 0) to the free edge of a leaf, the one away from its hinge. The full
# opening, from one free edge to the other, is twice that.
#   0     closed: the free edges touch, 1.63 m in front of the focus
#   1.89  leaves parallel to the axis (90 degrees)
#   4.23  flat against the front (180 degrees), as here
# To set it, change the last angle of the template, for both leaves:
#   angle = acos((1.89 - half_opening) / 2.34), from ${format(leafAngle(0), 1)} (closed) to 180
# Beyond about 3.5 m, the real doors start to shade the concentrator.
- template: &door
    name: leaf
    primary: 0
    transform: {rotation: [0, 0, ${format(leafAngle(WIDE_OPEN), 1)}]}
    geometry:
    - {material: *concrete, plane: {clip: [{operation: AND, vertices: [[-2.34, -4.075], [-2.34, 4.075], [0, 4.075], [0, -4.075]]}]}, transform: {rotation: [90, 0, 0]}}
- entity: {name: door_east, transform: {translation: [1.89, -0.25, -1.075]}, children: [*door]}
- entity: {name: door_west, transform: {translation: [-1.89, -0.25, -1.075], rotation: [0, 180, 0]}, children: [*door]}
# The horizontal triangle that closes the top of the doors, hinged on the front.
# Two positions, the first angle: 0 (closed) or 120 (open, folded down inside
# the building). The real one can only be open when the leaves are open enough:
# the limit is not known, and Solstice does not check it.
- entity:
    name: top_flap
    primary: 0
    transform: {translation: [0, -0.25, 3], rotation: [120, 0, 0]}
    geometry: [{material: *concrete, plane: {clip: [{operation: AND, vertices: [[-1.89, 0], [1.89, 0], [0, -1.38]]}]}}]

# Target for the flux: a transparent square of 1.5 m x 1.5 m at the focus, facing
# the concentrator. To get its flux, name it in the receivers file (option -R of
# Solstice): - {name: focus, side: FRONT}
- entity:
    name: focus
    primary: 0
    transform: {rotation: [90, 0, 0]}
    geometry: [{material: {virtual: ""}, plane: {clip: [{operation: AND, vertices: [[-0.75, -0.75], [-0.75, 0.75], [0.75, 0.75], [0.75, -0.75]]}]}}]

# --- Heliostats: 15 x 12 flat facets, turned to send the sunlight south ------
- geometry: &heliostat_facets
${mirrors.join('\n')}
- template: &heliostat
    name: pivot
    # zx_pivot reflects with local +Y as normal; the normal of the facets is +Z.
    zx_pivot: {spacing: 0.15, target: {direction: [0, -1, 0]}}
    children:
    - {name: mirrors, primary: 1, transform: {rotation: [-90, 0, 0]}, geometry: *heliostat_facets}

${heliostats.join('\n')}

# --- Facets of the concentrator: focal length (m), width x height (mm) -------
${[...geometries.values()].join('\n')}

# --- Concentrator: eight tiers of panels, numbered as in the thesis ----------
# Rows from the bottom, columns from the axis outward.
- entity:
    name: concentrator
    children:
${concentrator.join('\n')}
`;
}

if (import.meta.main) {
  const path = join(import.meta.dirname, '..', 'examples', 'odeillo.yaml');
  writeFileSync(path, odeilloYaml());
}
