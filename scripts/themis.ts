// Writes examples/themis.yaml, the Thémis solar tower as run by PROMES-CNRS:
//   node scripts/themis.ts
// Figures, cited below as:
//   [note]    E. Guillot, Thémis solar tower plant: a short technical
//             description, PROMES-CNRS, 2026, CC BY 4.0,
//             https://doi.org/10.5281/zenodo.25632549
//   [thesis]  F. Hénault, 1987, chapter II (pages 108 to 119),
//             http://francois.henault.free.fr/odeillo/these/chap2.pdf
//   [2017]    A. Sánchez-González et al., Solar Energy 150,
//             https://hal.science/hal-03368189v1
// World frame: X east, Y north, Z up; origin below the focus, at the height of
// the foot of the tower.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, vector, type Vector } from './odeillo.ts';

/** Focal point: 86 m above the foot of the tower [note]. */
const FOCUS: Vector = [0, 0, 86];

// --- Second focal point, Mini-Pégase -----------------------------------------
// [note] gives 1.5 m x 1.5 m and a height of about 81 m, and draws it on the
// section of the tower: in the part of the front that leans by 30 degrees, below
// the main opening. The other figures are read on that section, within 20 cm.
/** Leaning front, in front of the plane of the main opening, m. */
const PANEL_AHEAD = 1.58;
const PANEL_TOP = 82.45;
/** Front of the vertical wall below it, m north of the main focal point. */
const WALL = -1.55;
const [LEAN_COS, LEAN_SIN] = [Math.sqrt(3) / 2, 0.5];
/** The point of the leaning front at the height `z`, `behind` it. */
const onPanel = (z: number, behind = 0): Vector => [
  0,
  (PANEL_AHEAD + (z - FOCUS[2]) * LEAN_SIN) / LEAN_COS - behind * LEAN_COS,
  z + behind * LEAN_SIN,
];
/** Where the leaning front meets the wall. */
const PANEL_FOOT = FOCUS[2] - (PANEL_AHEAD - WALL * LEAN_COS) / LEAN_SIN;
export const MINI_PEGASE: Vector = onPanel(81);

/** The leaning front, 8.4 m wide and 50 cm thick, around the opening of Mini-Pégase. */
function leaningFront(): string {
  const half = 0.75 * LEAN_COS; // half height of the opening
  const block = (x: number, width: number, from: number, to: number) => {
    const [, y, z] = onPanel((from + to) / 2, 0.25);
    const size = [width, 0.5, (to - from) / LEAN_COS] as const;
    return `    - {material: *cladding, cuboid: {size: ${vector(size, 3)}}, transform: {translation: ${vector([x, y, z], 3)}, rotation: [-30, 0, 0]}}`;
  };
  return [
    block(-2.475, 3.45, PANEL_FOOT, PANEL_TOP),
    block(2.475, 3.45, PANEL_FOOT, PANEL_TOP),
    block(0, 1.5, PANEL_FOOT, MINI_PEGASE[2] - half),
    block(0, 1.5, MINI_PEGASE[2] + half, PANEL_TOP),
  ].join('\n');
}
const WALL_FOOT = 72;

/**
 * The heliostats run by PROMES-CNRS: centre of rotation, from the coordinate
 * file of [note]. F09 is "F9" in the file, which wrongly leaves it out of the
 * 107; the table of the PDF has it.
 */
export const HELIOSTATS: readonly (readonly [string, number, number, number])[] = [
  ['A01', -23.644, 47.846, 20.58],
  ['A02', -34.97, 55.811, 21.073],
  ['A03', -23.961, 60.846, 22.074],
  ['A04', -56.41, 56.334, 20.564],
  ['A05', -46.46, 63.429, 20.676],
  ['A06', -35.627, 69.007, 21.782],
  ['A07', -24.24, 73.2, 23.574],
  ['A09', -67.23, 63.223, 20.98],
  ['A10', -57.504, 70.646, 21.765],
  ['A11', -47.234, 77.163, 22.164],
  ['A12', -36.055, 82.071, 23.275],
  ['A13', -24.403, 85.608, 24.863],
  ['A14', -86.469, 61.349, 22.073],
  ['A15', -78.218, 70.358, 22.583],
  ['A16', -68.74, 78.174, 22.883],
  ['A17', -58.655, 85.034, 23.783],
  ['A18', -47.727, 90.52, 24.583],
  ['A19', -36.369, 94.913, 26.073],
  ['A20', -24.66, 98.215, 26.783],
  ['B01', -11.834, 38.139, 17.834],
  ['B02', -0.149, 39.902, 17.821],
  ['B03', 11.67, 38.695, 17.816],
  ['B04', -12.204, 51.519, 21.067],
  ['B06', 11.683, 51.225, 21.073],
  ['B07', -12.326, 64.001, 22.076],
  ['B08', -0.288, 64.82, 22.074],
  ['B09', 11.71, 63.756, 22.076],
  ['B10', -12.397, 75.785, 23.872],
  ['B11', -0.31, 76.649, 23.278],
  ['B12', 11.738, 75.768, 23.074],
  ['B13', -12.491, 87.885, 25.17],
  ['B14', -0.332, 88.508, 24.874],
  ['B15', 11.724, 87.823, 24.465],
  ['B16', -12.616, 99.952, 27.283],
  ['B17', 11.75, 99.83, 26.373],
  ['C01', 23.259, 47.899, 20.057],
  ['C02', 23.339, 60.56, 21.578],
  ['C03', 34.577, 55.938, 20.571],
  ['C04', 23.485, 72.942, 22.675],
  ['C05', 34.823, 68.683, 22.571],
  ['C06', 45.728, 63.181, 21.568],
  ['C07', 23.622, 85.53, 23.873],
  ['C08', 35.182, 81.772, 24.069],
  ['C09', 46.105, 76.495, 24.083],
  ['C10', 56.127, 69.641, 23.683],
  ['C11', 66.061, 62.424, 23.183],
  ['C12', 23.802, 98.194, 26.075],
  ['C13', 35.514, 94.962, 26.073],
  ['C14', 46.649, 90.087, 26.073],
  ['C15', 57.064, 83.901, 25.168],
  ['C17', 77.088, 69.683, 24.573],
  ['C18', 85.824, 60.993, 23.283],
  ['D01', -98.382, 70.786, 23.178],
  ['D02', -88.922, 78.915, 24.078],
  ['D03', -79.56, 86.845, 24.578],
  ['D04', -69.19, 93.475, 26.271],
  ['D06', -47.318, 104.503, 28.353],
  ['D08', -100.877, 89.902, 25.773],
  ['D09', -90.182, 96.659, 26.863],
  ['D10', -80.44, 104.031, 27.86],
  ['D11', -69.765, 110.147, 28.768],
  ['D12', -58.782, 115.426, 29.743],
  ['D13', -48.052, 121.161, 29.972],
  ['D14', -121.779, 93.708, 26.258],
  ['D15', -112.519, 102, 27.27],
  ['D16', -102.334, 109.183, 28.253],
  ['D17', -92.716, 116.702, 29.263],
  ['D18', -82.132, 122.986, 30.168],
  ['D19', -71.118, 128.347, 31.053],
  ['D20', -59.961, 133.261, 32.068],
  ['D21', -48.984, 138.53, 32.653],
  ['E01', -36.128, 109.172, 28.85],
  ['E02', -24.596, 112.888, 28.768],
  ['E03', -12.657, 115.167, 28.458],
  ['E06', 23.416, 111.783, 28.363],
  ['E07', 35.227, 108.84, 28.548],
  ['E08', -36.708, 125.513, 30.66],
  ['E09', -24.813, 128.003, 30.763],
  ['E10', -12.711, 129.509, 30.85],
  ['E11', -0.552, 129.869, 30.653],
  ['E15', -37.388, 142.168, 33.478],
  ['E16', -25.094, 143.217, 33.673],
  ['E17', -12.764, 143.197, 33.753],
  ['E18', -0.634, 143.914, 33.658],
  ['E19', 11.557, 144.035, 33.568],
  ['E20', 23.767, 143.109, 33.453],
  ['E21', 35.848, 141.297, 33.248],
  ['F01', 46.899, 105.292, 28.748],
  ['F02', 57.537, 99.394, 28.448],
  ['F03', 67.398, 92.353, 27.663],
  ['F04', 77.217, 85.158, 27.65],
  ['F05', 87.492, 78.035, 26.985],
  ['F06', 95.22, 68.638, 26.073],
  ['F07', 47.2, 121.179, 30.543],
  ['F08', 58.395, 116.423, 30.353],
  ['F09', 68.543, 109.715, 30.233],
  ['F10', 77.742, 101.794, 30.228],
  ['F11', 87.849, 94.832, 30.148],
  ['F12', 97.533, 87.176, 29.653],
  ['F14', 47.737, 138.513, 32.748],
  ['F15', 59.26, 134.485, 32.548],
  ['F16', 70.174, 129.145, 32.258],
  ['F17', 80.035, 121.985, 32.258],
  ['F18', 89.159, 113.899, 32.143],
  ['F19', 98.847, 106.48, 32.053],
  ['F20', 107.566, 97.991, 31.838],
  ['F21', 114.643, 88.08, 31.648],
];

// --- CETHEL III bis heliostat [note, page 5] ---------------------------------
// u to the right and v up, seen from the front, from the centre of rotation.
interface Module {
  name: string;
  u: number;
  v: number;
  kind: 'large' | 'small';
}

const MODULES: readonly Module[] = [
  { name: 'm1', u: -3.454, v: -1.86, kind: 'large' },
  { name: 'm2', u: -1.468, v: -1.86, kind: 'large' },
  { name: 'm3', u: 1.468, v: -1.86, kind: 'large' },
  { name: 'm4', u: 3.454, v: -1.86, kind: 'large' },
  { name: 'm5', u: -3.454, v: 1.86, kind: 'large' },
  { name: 'm6', u: -1.468, v: 1.86, kind: 'large' },
  { name: 'm7', u: 1.468, v: 1.86, kind: 'large' },
  { name: 'm8', u: 3.454, v: 1.86, kind: 'large' },
  { name: 'm9', u: 0, v: 2.39, kind: 'small' },
];

/** Mirrors of a module: size, and offsets of the strips, 24 mm apart. */
const MIRRORS = {
  large: { width: 0.598, height: 1.81, strips: [-0.622, 0, 0.622] },
  small: { width: 0.414, height: 1.28, strips: [-0.219, 0.219] },
};

/** Focal lengths of the modules, as built, m [note], [thesis]. */
const MODULE_FOCALS = [100, 140, 200, 240];

export const distanceToFocus = (x: number, y: number, z: number): number =>
  Math.hypot(x - FOCUS[0], y - FOCUS[1], z - FOCUS[2]);

export const moduleFocal = (distance: number): number =>
  MODULE_FOCALS.reduce((a, b) => (Math.abs(b - distance) < Math.abs(a - distance) ? b : a));

const degrees = (r: number) => (r * 180) / Math.PI;

/** A module tangent to the sphere of radius 2 × focal length of the heliostat [thesis]. */
export function modulePose(u: number, v: number, focal: number) {
  const radius = 2 * focal;
  const tilt = Math.asin(-u / radius);
  return {
    translation: [u, v, radius - Math.sqrt(radius ** 2 - u ** 2 - v ** 2)] as const,
    rotation: [degrees(Math.asin(v / (radius * Math.cos(tilt)))), degrees(tilt), 0] as const,
  };
}

/** Mirrors curved along their long side only, on strips tangent to a sphere [thesis]. */
function moduleGeometry(kind: 'large' | 'small', focal: number): string {
  const { width, height, strips } = MIRRORS[kind];
  const x = format(width / 2, 4);
  const lines = strips.flatMap((u) => {
    const pose =
      u === 0
        ? ''
        : `, transform: {translation: ${vector([u, 0, u ** 2 / (4 * focal)], 6)}, rotation: ${vector([0, degrees(-Math.atan(u / (2 * focal))), 0], 5)}}`;
    return [
      [-height, 0],
      [0, height],
    ].map(
      ([low, high]) =>
        `  - {material: *mirror, parabolic-cylinder: {focal: ${focal}, clip: [{operation: AND, vertices: [[-${x}, ${low}], [-${x}, ${high}], [${x}, ${high}], [${x}, ${low}]]}]}${pose}}`,
    );
  });
  return [`- geometry: &${kind}_f${focal}`, ...lines].join('\n');
}

const HEADER = `# =============================================================================
# themis.yaml — the Thémis solar tower (Targasonne, France): the 107 heliostats
# operated by PROMES-CNRS, of 9 modules and 52 mirrors each, aimed at the main
# focal point, 86 m above the foot of the tower. The second one, Mini-Pégase, is
# there too, and no heliostat aims at it here.
#
# Written by scripts/themis.ts of solstice-gui: change the script, not this file.
#   solstice -D 270,45 -n 100000 -R <receivers> themis.yaml
# Units: metres, degrees. Frame: right-handed, Z up; X east, Y north, origin
# below the focal point, at the height of the foot of the tower.
#
# Sources
# - Places of the heliostats (centres of rotation), sizes and places of the
#   mirrors, tower: E. Guillot, "Thémis solar tower plant: a short technical
#   description", PROMES-CNRS, 2026, https://doi.org/10.5281/zenodo.25632549,
#   CC BY 4.0. Changed here: heliostat "F9" of its coordinate file is named F09
#   and counted among the 107, as in its PDF. B09, B14, D14 and F12 differ by
#   0.3 to 9 cm between the two: the file is followed.
# - Shape of the mirrors and of the modules: F. Hénault, thesis, Université
#   Paris XI, 1987, chapter II,
#   http://francois.henault.free.fr/odeillo/these/chap2.pdf
# - Axis of the tower and cladding of its head: drawings of the project, given
#   by PROMES-CNRS, not public.
# - Slope error, about 1 mrad: A. Sánchez-González et al., Solar Energy 150,
#   2017, https://hal.science/hal-03368189v1
#
# Simplified or assumed
# - Canting: each heliostat is focused at its distance to the focal point. The
#   real ones are optimised by hand, one by one.
# - Curvature of the modules: the nearest of the focal lengths as built, 100 or
#   140 m here. PROMES-CNRS now uses 9 groups, whose values are not published.
# - Reflectivity 0.90: average of clean mirrors. It ranges from 0.70 (dusty) to
#   0.95 (new).
# - Mirrors pass through the centre of rotation: the real offset is not given.
# - Tower: a plain cylinder. Its axis is 8 m south of the focal point, as on the
#   drawings of the project, instead of about 8.7 m in the note.
# - Metal cladding of the head of the tower: a shell of 50 cm, without its frame
#   and floors. Some lengths are read on the drawings by scale. It reflects
#   nothing, by choice: Solstice is not reliable in a matte cavity (solstice-gui,
#   docs/OPEN_QUESTIONS.md).
# - Mini-Pégase: size and height (about 81 m) are those of the note. Its place in
#   the front is read on the section drawn there, within 20 cm. It is assumed to
#   be in the middle of the width, and to lean by 30 degrees as the front does.
# - No pedestals, no terraces, no other buildings, and none of the 94
#   heliostats that PROMES-CNRS does not use.
# =============================================================================
`;

export function themisYaml(): string {
  const focals = new Set<number>();
  const heliostats = HELIOSTATS.map(([name, x, y, z]) => {
    const distance = distanceToFocus(x, y, z);
    const focal = moduleFocal(distance);
    focals.add(focal);
    const modules = MODULES.map(({ name: module, u, v, kind }) => {
      const { translation, rotation } = modulePose(u, v, distance);
      return `        - {name: ${module}, primary: 1, transform: {translation: ${vector(translation, 5)}, rotation: ${vector(rotation, 5)}}, geometry: *${kind}_f${focal}}`;
    });
    return `- entity: # ${format(distance, 1)} m from the focal point
    name: ${name}
    transform: {translation: ${vector([x, y, z], 3)}}
    children:
    - name: pivot
      zx_pivot: *aim
      children:
      - name: mirrors
        transform: *upright
        children:
${modules.join('\n')}`;
  });
  const geometries = [...focals]
    .sort((a, b) => a - b)
    .flatMap((focal) => [moduleGeometry('large', focal), moduleGeometry('small', focal)]);

  return `${HEADER}
- sun: {dni: 1000, pillbox: {half_angle: 0.2664}}

# --- Materials ---------------------------------------------------------------
- material: &mirror
    front: {mirror: {reflectivity: 0.9, slope_error: 0.001}}
    back: {matte: {reflectivity: 0.1}}
- material: &concrete {matte: {reflectivity: 0.3}}
- material: &cladding {matte: {reflectivity: 0}}

# --- Tower: 8 m in diameter, its axis 8 m south of the focal point ------------
- entity:
    name: tower
    primary: 0
    transform: {translation: [0, -8, 50.775]}
    geometry: [{material: *concrete, cylinder: {radius: 4, height: 101.55, slices: 48}}]

# --- Metal cladding of the head of the tower: a shell of 50 cm ----------------
# 9.4 m wide. Its front leans by 30 degrees, square to the axis of the receiver.
- entity:
    name: cladding
    primary: 0
    geometry:
    # Side walls: tilted top, strip along the front, straight bottom
    - {material: *cladding, cuboid: {size: [0.5, 15.8, 10.4]}, transform: {translation: [-4.45, -1.26, 95.618], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [0.5, 4.5, 7.06]}, transform: {translation: [-4.45, -0.732, 85.233], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [0.5, 10.1, 24.5]}, transform: {translation: [-4.45, -5.6, 82.75]}}
    - {material: *cladding, cuboid: {size: [0.5, 15.8, 10.4]}, transform: {translation: [4.45, -1.26, 95.618], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [0.5, 4.5, 7.06]}, transform: {translation: [4.45, -0.732, 85.233], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [0.5, 10.1, 24.5]}, transform: {translation: [4.45, -5.6, 82.75]}}
    # Front, in the plane of the receiver, around its opening of 4 m x 4 m
    - {material: *cladding, cuboid: {size: [2.2, 0.5, 16]}, transform: {translation: [-3.1, 1.283, 88.723], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [2.2, 0.5, 16]}, transform: {translation: [3.1, 1.283, 88.723], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [4, 0.5, 3]}, transform: {translation: [0, -1.967, 83.094], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [4, 0.5, 9]}, transform: {translation: [0, 3.033, 91.754], rotation: [-30, 0, 0]}}
    # Front below the receiver: leaning, around the opening of Mini-Pégase, then
    # straight down
${leaningFront()}
    - {material: *cladding, cuboid: {size: ${vector([8.4, 0.5, PANEL_FOOT - WALL_FOOT], 3)}}, transform: {translation: ${vector([0, WALL - 0.25, (PANEL_FOOT + WALL_FOOT) / 2], 3)}}}
    # Floor, roofs, back on each side of the tower
    - {material: *cladding, cuboid: {size: [8.4, 9.1, 1.5]}, transform: {translation: [0, -6.1, 71.25]}}
    - {material: *cladding, cuboid: {size: [8.4, 9.66, 0.5]}, transform: {translation: [0, 2.308, 97.658], rotation: [-30, 0, 0]}}
    - {material: *cladding, cuboid: {size: [8.4, 8.85, 0.5]}, transform: {translation: [0, -6.225, 99.95]}}
    - {material: *cladding, cuboid: {size: [1.3, 0.5, 23]}, transform: {translation: [-3.55, -10.4, 83.5]}}
    - {material: *cladding, cuboid: {size: [1.3, 0.5, 23]}, transform: {translation: [3.55, -10.4, 83.5]}}

# --- Targets for the flux: transparent, in the two openings -------------------
# To get their flux, name them in the receivers file (option -R of Solstice):
#   - {name: receiver, side: FRONT}
#   - {name: mini_pegase, side: FRONT}
# Main focal point: the opening of the historic receiver, 4 m x 4 m, looking
# down at 30 degrees.
- entity:
    name: receiver
    primary: 0
    transform: {translation: ${vector(FOCUS, 0)}, rotation: [-120, 0, 0]}
    anchors: [{name: focus, position: [0, 0, 0]}]
    geometry: [{material: {virtual: ""}, plane: {clip: [{operation: AND, vertices: [[-2, -2], [-2, 2], [2, 2], [2, -2]]}]}}]
# Second focal point, Mini-Pégase: 1.5 m x 1.5 m, about 81 m above the ground.
- entity:
    name: mini_pegase
    primary: 0
    transform: {translation: ${vector(MINI_PEGASE, 3)}, rotation: [-120, 0, 0]}
    anchors: [{name: focus, position: [0, 0, 0]}]
    geometry: [{material: {virtual: ""}, plane: {clip: [{operation: AND, vertices: [[-0.75, -0.75], [-0.75, 0.75], [0.75, 0.75], [0.75, -0.75]]}]}}]

# --- Modules: strips of two mirrors, curved along their long side -------------
${geometries.join('\n')}

# --- Shared by the heliostats (these templates are not instantiated) ----------
- template:
    name: shared
    # zx_pivot reflects with local +Y as normal; the normal of the modules is +Z.
    zx_pivot: &aim {target: {anchor: receiver.focus}}
    children:
    - name: upright
      transform: &upright {rotation: [-90, 0, 180]}
# To aim a heliostat at Mini-Pégase, write *aim_mini_pegase instead of *aim in
# it. The real one takes two or three dozen heliostats at most.
- template:
    name: shared_mini_pegase
    zx_pivot: &aim_mini_pegase {target: {anchor: mini_pegase.focus}}

# --- Heliostats: modules 1 to 4 below, 5 to 8 above, 9 above the pedestal ------
${heliostats.join('\n')}
`;
}

if (import.meta.main) {
  writeFileSync(join(import.meta.dirname, '..', 'examples', 'themis.yaml'), themisYaml());
}
