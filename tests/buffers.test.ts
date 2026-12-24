import { describe, expect, it } from 'vitest';
import { meshQuadric } from '../src/geometry/shapes/quadric';
import { buildSceneModel, type SceneObject } from '../src/model/scene';
import { clearMeshCache, MAX_DISPLAY_CELLS, meshOf } from '../src/scene/buffers';
import { loadYaml } from '../src/yaml/load';

// Diagnostics found while meshing quadrics (spec: solstice-format.md#clip, D10).

function firstObject(shape: string): SceneObject {
  const m = buildSceneModel(
    loadYaml(
      `- sun: {dni: 1}\n- entity: {name: e, primary: 1, geometry: [{material: {virtual: ""}, ${shape}}]}\n`,
    ).doc,
  );
  const o = m.roots[0]?.objects[0];
  if (!o) throw new Error('no object');
  return o;
}

describe('meshOf diagnostics', () => {
  it('warns when a SUB hole lies inside one grid triangle (D10)', () => {
    const o = firstObject(
      'plane: {clip: [{operation: AND, circle: {radius: 2}}, {operation: SUB, circle: {radius: 0.05, center: [1, 0]}}]}',
    );
    const r = meshOf(o);
    expect(r.mesh).toBeDefined();
    expect(r.diagnostics[0]!.range).toEqual(o.clips![1]!.range); // points at clip[1]
    expect(r.diagnostics.map((d) => [d.severity, d.message])).toEqual([
      [
        'warning',
        'e plane: clip[1] leaves a hole inside a single grid triangle; Solstice does not cut it (D10). Raise `slices`.',
      ],
    ]);
  });
  it('says so when the grid is capped for display', () => {
    const o = firstObject(
      'parabolic-cylinder: {focal: 1, slices: 256, clip: [{operation: AND, vertices: [[-50,-0.5],[50,-0.5],[50,0.5],[-50,0.5]]}]}',
    );
    const r = meshOf(o);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]!.severity).toBe('info');
    expect(r.diagnostics[0]!.message).toMatch(
      /^e parabolic-cylinder: drawn with \d+ slices instead of 256/,
    );
    expect(r.mesh!.indices.length / 3).toBeLessThanOrEqual(2 * MAX_DISPLAY_CELLS);
  });
  it('does not claim D10 under the display cap: the solver grid is finer (review #8)', () => {
    // 1000 × 10 at 400 slices: solver cell 0.025 < hole 0.06, so Solstice cuts it;
    // the drawn grid (capped) is coarser and keeps the hole inside one triangle.
    const o = firstObject(
      'plane: {slices: 400, clip: [{operation: AND, vertices: [[0,0],[1000,0],[1000,10],[0,10]]}, {operation: SUB, circle: {radius: 0.03, center: [500.2, 5.1]}}]}',
    );
    const r = meshOf(o);
    expect(r.diagnostics.some((d) => d.message.includes('Solstice does not cut it'))).toBe(false);
    // Checked on the solver grid: the hole straddles its cells, so it is cut.
    expect(r.diagnostics.map((d) => d.severity)).toEqual(['info']);
    expect(r.diagnostics[0]!.message).toMatch(/drawn with \d+ slices instead of 400/);
  });
  it('still warns about a real D10 case under the display cap (solver grid, analytic)', () => {
    // Solver cell 0.025: the hole (r = 0.001) sits inside the solver triangle
    // of cell [500.300, 500.325] × [5.000, 5.025], below its diagonal, but
    // straddles the drawn grid edge x = 1551·10/31 ≈ 500.3226.
    const o = firstObject(
      'plane: {slices: 400, clip: [{operation: AND, vertices: [[0,0],[1000,0],[1000,10],[0,10]]}, {operation: SUB, circle: {radius: 0.001, center: [500.322, 5.003]}}]}',
    );
    const r = meshOf(o);
    expect(r.diagnostics.map((d) => d.severity)).toEqual(['warning', 'info']);
    expect(r.diagnostics[0]!.message).toMatch(/^e plane: clip\[1\] leaves a hole .* \(D10\)/);
    expect(r.diagnostics[1]!.message).toMatch(/drawn with 31 slices instead of 400/);
  });
  it('applies the same rule to the hemisphere disc', () => {
    const o = firstObject(
      'hemisphere: {radius: 1, slices: 4096, clip: [{operation: SUB, circle: {radius: 0.0001, center: [0.5, 0.1]}}]}',
    );
    const r = meshOf(o);
    expect(r.diagnostics.map((d) => d.severity)).toEqual(['info', 'info']);
    expect(r.diagnostics[0]!.message).toMatch(/cannot be checked at display resolution/);
  });
  it('is silent for a regular quadric', () => {
    expect(
      meshOf(firstObject('parabol: {focal: 2, clip: [{operation: AND, circle: {radius: 1}}]}'))
        .diagnostics,
    ).toEqual([]);
  });
});

describe('cut sheets shared between surfaces', () => {
  const clip = [
    { operation: 'AND', contour: [[-3, -2], [-3, 2], [3, 2], [3, -2]] }, // prettier-ignore
    { operation: 'SUB', contour: [[0, 0], [0, 1], [1, 0]] }, // prettier-ignore
  ] as const;
  const yaml =
    'clip: [{operation: AND, vertices: [[-3,-2],[-3,2],[3,2],[3,-2]]}, {operation: SUB, vertices: [[0,0],[0,1],[1,0]]}]';
  const parabol = (focal: number, slices: number) =>
    meshOf(firstObject(`parabol: {focal: ${focal}, slices: ${slices}, ${yaml}}`)).mesh!;

  it('cuts mirrors that differ by their focal length once, each keeping its own mesh', () => {
    clearMeshCache();
    const meshes = [50, 80, 120].map((f) => parabol(f, 16));
    expect(meshes[1]!.indices).toBe(meshes[0]!.indices);
    expect(meshes[2]!.indices).toBe(meshes[0]!.indices);
    [50, 80, 120].forEach((focal, i) => {
      const alone = meshQuadric({ surface: { kind: 'parabol', focal }, clips: clip, slices: 16 });
      expect(meshes[i]).toEqual(alone.mesh);
    });
  });
  it('does not share a sheet of other slices, polyclips or disc', () => {
    clearMeshCache();
    parabol(50, 16);
    const alone = meshQuadric({ surface: { kind: 'parabol', focal: 50 }, clips: clip, slices: 12 });
    expect(parabol(50, 12)).toEqual(alone.mesh);
    const bowl = (radius: number) =>
      meshOf(firstObject(`hemisphere: {radius: ${radius}, slices: 8}`)).mesh!;
    expect(bowl(1).positions).not.toEqual(bowl(2).positions);
    const { mesh } = meshQuadric({ surface: { kind: 'hemisphere', radius: 2 }, clips: [], slices: 8 }); // prettier-ignore
    expect(bowl(2)).toEqual(mesh);
  });
});
