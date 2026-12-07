import { describe, expect, it } from 'vitest';
import { buildSceneModel, type SceneObject } from '../src/model/scene';
import { MAX_DISPLAY_CELLS, meshOf } from '../src/scene/buffers';
import { loadYaml } from '../src/yaml/load';

// Diagnostics found while meshing quadrics (spec: solstice-format.md#clip, D10).

function firstObject(shape: string): SceneObject {
  const m = buildSceneModel(
    loadYaml(
      `- sun: {dni: 1}\n- entity: {name: e, primary: 1, geometry: [{material: {virtual: {}}, ${shape}}]}\n`,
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
    const r = meshOf(o, {});
    expect(r.mesh).toBeDefined();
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
    const r = meshOf(o, {});
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]!.severity).toBe('info');
    expect(r.diagnostics[0]!.message).toMatch(
      /^e parabolic-cylinder: drawn with \d+ slices instead of 256/,
    );
    expect(r.mesh!.indices.length / 3).toBeLessThanOrEqual(2 * MAX_DISPLAY_CELLS);
  });
  it('is silent for a regular quadric', () => {
    expect(
      meshOf(firstObject('parabol: {focal: 2, clip: [{operation: AND, circle: {radius: 1}}]}'), {})
        .diagnostics,
    ).toEqual([]);
  });
});
