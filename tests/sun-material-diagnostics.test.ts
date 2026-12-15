import { describe, expect, it } from 'vitest';
import { buildSceneModel } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';
import { readFixture } from './helpers';

const SUN = '- sun: {dni: 1000}\n';
const errors = (text: string) =>
  buildSceneModel(loadYaml(text).doc)
    .diagnostics.filter((d) => d.severity === 'error')
    .map((d) => d.message);
/** Diagnostics of a scene with `sun` and one object whose material is `mtl`. */
const withMaterial = (mtl: string) =>
  errors(
    `${SUN}- entity: {name: e, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: ${mtl}}]}\n`,
  );

describe('sun diagnostics (spec: solstice-format.md#sun)', () => {
  it('accepts a sun with a shape and a spectrum', () => {
    expect(
      errors('- sun: {dni: 1, buie: {csr: 0.1}, spectrum: [{wavelength: 1, data: 1}]}\n'),
    ).toEqual([]);
  });

  it('requires exactly one sun (spec: #top-level)', () => {
    expect(errors('- material: {virtual: ""}\n')).toEqual([
      'no sun definition (exactly one `sun` is required)',
    ]);
    expect(errors(`${SUN}${SUN}${SUN}`)).toEqual([
      'a sun is already defined (exactly one sun: a pivot `sun` target must be an alias to it)',
      'a sun is already defined (exactly one sun: a pivot `sun` target must be an alias to it)',
    ]);
  });

  it('requires dni in ]0, INF)', () => {
    expect(errors('- sun: {}\n')).toEqual(['sun: missing required parameter `dni`']);
    expect(errors('- sun: {dni: 0}\n')).toEqual(['sun: `dni` = 0 is out of ]0, INF)']);
  });

  it('rejects unknown keys and a non-mapping sun', () => {
    expect(errors('- sun: {dni: 1, direction: [0, 0, 1]}\n')).toEqual([
      'sun: unknown parameter `direction`',
    ]);
    expect(errors('- sun: 1000\n')).toEqual(['sun: expected a mapping']);
  });

  it('allows at most one sun shape', () => {
    expect(errors('- sun: {dni: 1, pillbox: {half_angle: 0.2}, buie: {csr: 0.1}}\n')).toEqual([
      'sun: at most one sun shape, found `pillbox`, `buie`',
    ]);
  });

  it('checks the shape parameter bounds', () => {
    expect(errors('- sun: {dni: 1, pillbox: {half_angle: 91}}\n')).toEqual([
      'sun pillbox: `half_angle` = 91 is out of ]0, 90]',
    ]);
    // D13: the parser bounds std_dev to ]0, 90].
    expect(errors('- sun: {dni: 1, gaussian: {std_dev: 91}}\n')).toEqual([
      'sun gaussian: `std_dev` = 91 is out of ]0, 90]',
    ]);
    expect(errors('- sun: {dni: 1, buie: {csr: 0.9}}\n')).toEqual([
      'sun buie: `csr` = 0.9 is out of [0.000001, 0.849]',
    ]);
    expect(errors('- sun: {dni: 1, buie: {}}\n')).toEqual([
      'sun buie: missing required parameter `csr`',
    ]);
  });
});

describe('material diagnostics (spec: solstice-format.md#material)', () => {
  it('accepts every descriptor with its structured keys', () => {
    expect(
      withMaterial(
        '{mirror: {reflectivity: [{wavelength: 1, data: 0.9}], slope_error: 0, microfacet: PILLBOX, normal_map: {path: n.ppm}}}',
      ),
    ).toEqual([]);
    expect(withMaterial('{matte: {reflectivity: 1}}')).toEqual([]);
    expect(
      withMaterial(
        '{dielectric: {medium_i: {refractive_index: 1, extinction: 0}, medium_t: {refractive_index: 1.5, extinction: 0}}}',
      ),
    ).toEqual([]);
    expect(
      withMaterial(
        '{thin_dielectric: {thickness: 0, medium_i: {refractive_index: 1, extinction: 0}, medium_t: {refractive_index: 1.5, extinction: 0}}}',
      ),
    ).toEqual([]);
    expect(withMaterial('{front: {virtual: ""}, back: {matte: {reflectivity: 0}}}')).toEqual([]);
  });

  it('checks the scalar parameters', () => {
    expect(withMaterial('{mirror: {reflectivity: 0.9}}')).toEqual([
      'e material mirror: missing required parameter `slope_error`',
    ]);
    expect(
      withMaterial('{mirror: {reflectivity: 0.9, slope_error: 0, microfacet: gauss}}'),
    ).toEqual(['e material mirror: `microfacet` must be one of BECKMANN, PILLBOX']);
    expect(
      withMaterial(
        '{thin_dielectric: {medium_i: {refractive_index: 1, extinction: 0}, medium_t: {refractive_index: 1.5, extinction: 0}}}',
      ),
    ).toEqual(['e material thin_dielectric: missing required parameter `thickness`']);
  });

  it('requires both media of a dielectric', () => {
    expect(withMaterial('{dielectric: {medium_i: {refractive_index: 1, extinction: 0}}}')).toEqual([
      'e material dielectric: missing required parameter `medium_t`',
    ]);
  });

  it('rejects unknown parameters, descriptors and a normal map on virtual', () => {
    expect(withMaterial('{matte: {reflectivity: 1, roughness: 0}}')).toEqual([
      'e material matte: unknown parameter `roughness`',
    ]);
    expect(withMaterial('{glass: {}}')).toEqual([
      'e material: unknown material descriptor `glass`',
    ]);
    expect(withMaterial('{virtual: {normal_map: {path: n.ppm}}}')).toEqual([
      'e material: `virtual` takes an empty scalar only (`virtual: ""`)',
    ]);
  });

  it('expects exactly one descriptor', () => {
    expect(withMaterial('{}')).toEqual([
      'e material: missing material descriptor (mirror, matte, dielectric, thin_dielectric, virtual)',
    ]);
    expect(withMaterial('{matte: {reflectivity: 1}, virtual: ""}')).toEqual([
      'e material: expected one material descriptor, found `matte`, `virtual`',
    ]);
  });

  it('accepts `virtual:` and `virtual: ""`', () => {
    expect(withMaterial('{virtual: }')).toEqual([]);
    expect(withMaterial("{virtual: ''}")).toEqual([]);
  });

  it('rejects `virtual: {}`, `~` and `null` (Q15: an empty scalar only)', () => {
    const msg = 'e material: `virtual` takes an empty scalar only (`virtual: ""`)';
    expect(withMaterial('{virtual: {}}')).toEqual([msg]);
    expect(withMaterial('{virtual: ~}')).toEqual([msg]);
    expect(withMaterial('{virtual: null}')).toEqual([msg]);
  });

  it('needs both sides of a double-sided material, and nothing else', () => {
    expect(withMaterial('{front: {virtual: ""}}')).toEqual([
      'e material: missing `back` (a double-sided material needs both sides)',
    ]);
    expect(withMaterial('{front: {virtual: ""}, back: {virtual: ""}, matte: {}}')).toEqual([
      'e material: unknown parameter `matte`',
    ]);
    expect(withMaterial('{front: {matte: {reflectivity: 2}}, back: {virtual: ""}}')).toEqual([
      'e material front matte: `reflectivity` = 2 is out of [0, 1]',
    ]);
  });

  it('requires a material on every object (spec: #geometry)', () => {
    expect(
      errors(`${SUN}- entity: {name: e, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}}]}\n`),
    ).toEqual(['e cuboid: missing required `material`']);
  });

  it('reports a shared material once, under its anchor', () => {
    const text =
      `${SUN}- material: &bad {matte: {reflectivity: 2}}\n` +
      '- entity: {name: a, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: *bad}]}\n' +
      '- entity: {name: b, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: *bad}]}\n';
    expect(errors(text)).toEqual(['material &bad matte: `reflectivity` = 2 is out of [0, 1]']);
  });

  it('names an aliased descriptor by its alias', () => {
    const text =
      `${SUN}- entity:\n    name: a\n    primary: 0\n    geometry:\n` +
      '    - cuboid: {size: [1, 1, 1]}\n      material: {front: &f {matte: {reflectivity: 2}}, back: *f}\n';
    expect(errors(text)).toEqual(['a material front matte: `reflectivity` = 2 is out of [0, 1]']);
  });

  it('finds E1 and E2 of the invalid-spec fixture', () => {
    const e = errors(readFixture('invalid-spec.yaml'));
    expect(e).toContain('no sun definition (exactly one `sun` is required)');
    expect(e).toContain('material &m matte: `reflectivity` = 1.5 is out of [0, 1]');
  });
});
