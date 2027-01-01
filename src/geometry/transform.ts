/**
 * Affine transforms with the Solstice convention.
 * spec: solstice-format.md#transform
 *
 * A transform is a 3x4 matrix `[R | T]` stored **column-major** in 12 numbers
 * (like RSys `d34`): columns 0..2 are R, column 3 is T. Applied as
 * `p' = R·p + T` with `R = Rx(rx)·Ry(ry)·Rz(rz)`, angles in degrees.
 *
 * The man page writes `Rx·Ry·Rz·(T + p)`; the code (RSys d33_rotation,
 * solstice_object.c, solstice-anim d34_muld34) does `R·p + T`, and a
 * `solstice -g` dump confirms the code (OPEN_QUESTIONS Q1, resolved).
 */
export type Vec3 = readonly [number, number, number];
export type Mat34 = readonly [
  number,
  number,
  number, // column 0
  number,
  number,
  number, // column 1
  number,
  number,
  number, // column 2
  number,
  number,
  number, // translation
];

export const IDENTITY: Mat34 = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

const DEG = Math.PI / 180;

/** `Rx(rx)·Ry(ry)·Rz(rz)` (degrees), column-major — same as RSys `d33_rotation`. */
export function rotationXYZ(rx: number, ry: number, rz: number): Mat34 {
  const c1 = Math.cos(rx * DEG),
    s1 = Math.sin(rx * DEG);
  const c2 = Math.cos(ry * DEG),
    s2 = Math.sin(ry * DEG);
  const c3 = Math.cos(rz * DEG),
    s3 = Math.sin(rz * DEG);
  const m = [
    c2 * c3,
    c1 * s3 + c3 * s1 * s2,
    s1 * s3 - c1 * c3 * s2,
    -c2 * s3,
    c1 * c3 - s1 * s2 * s3,
    c1 * s2 * s3 + c3 * s1,
    s2,
    -c2 * s1,
    c1 * c2,
    0,
    0,
    0,
  ];
  return m.map((v) => v + 0) as unknown as Mat34; // normalise -0
}

/** Matrix of a Solstice `transform: {translation, rotation}`. Missing parts default to 0. */
export function fromTransform(translation: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0]): Mat34 {
  const r = rotationXYZ(rotation[0], rotation[1], rotation[2]);
  return [
    r[0],
    r[1],
    r[2],
    r[3],
    r[4],
    r[5],
    r[6],
    r[7],
    r[8],
    translation[0],
    translation[1],
    translation[2],
  ];
}

/** `a·b` (apply b first, then a). */
export function multiply(a: Mat34, b: Mat34): Mat34 {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11] = a;
  const [b0, b1, b2, b3, b4, b5, b6, b7, b8, b9, b10, b11] = b;
  return [
    a0 * b0 + a3 * b1 + a6 * b2,
    a1 * b0 + a4 * b1 + a7 * b2,
    a2 * b0 + a5 * b1 + a8 * b2,
    a0 * b3 + a3 * b4 + a6 * b5,
    a1 * b3 + a4 * b4 + a7 * b5,
    a2 * b3 + a5 * b4 + a8 * b5,
    a0 * b6 + a3 * b7 + a6 * b8,
    a1 * b6 + a4 * b7 + a7 * b8,
    a2 * b6 + a5 * b7 + a8 * b8,
    a0 * b9 + a3 * b10 + a6 * b11 + a9,
    a1 * b9 + a4 * b10 + a7 * b11 + a10,
    a2 * b9 + a5 * b10 + a8 * b11 + a11,
  ];
}

/**
 * The angles of `rotationXYZ` (degrees) that give the rotation part of `m`,
 * the first one 0 when the second is ±90°, where only their sum counts.
 */
export function anglesXYZ(m: Mat34): Vec3 {
  const c2 = Math.hypot(m[0], m[3]);
  const ry = Math.atan2(m[6], c2);
  if (c2 < 1e-9) return [0, ry / DEG, Math.atan2(m[1], m[4]) / DEG];
  return [Math.atan2(-m[7], m[8]) / DEG, ry / DEG, Math.atan2(-m[3], m[0]) / DEG];
}

/** `m·p` for a point. */
export function applyToPoint(m: Mat34, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[3] * p[1] + m[6] * p[2] + m[9],
    m[1] * p[0] + m[4] * p[1] + m[7] * p[2] + m[10],
    m[2] * p[0] + m[5] * p[1] + m[8] * p[2] + m[11],
  ];
}

/** Column-major 4x4 (three.js `Matrix4.fromArray` / `elements` layout). */
export function toMatrix4Array(m: Mat34): number[] {
  return [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, m[9], m[10], m[11], 1];
}
