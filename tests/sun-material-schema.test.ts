import { describe, expect, it } from 'vitest';
import { isMap, parseDocument, type YAMLMap } from 'yaml';
import { readField } from '../src/edit/params';
import { locate } from '../src/model/locate';
import { checkComponent } from '../src/schema/fields';
import { formSections } from '../src/schema/forms';
import { carriedKeys, MATERIAL_SCHEMAS } from '../src/schema/material';
import { readParams, type ParamSchema, type ParamSpec } from '../src/schema/params';
import { SUN, SUN_SHAPES } from '../src/schema/sun';
import { PARSE_OPTIONS } from '../src/yaml/load';

const p = (s: ParamSchema, k: string): ParamSpec => {
  const spec = s[k];
  if (!spec) throw new Error(k);
  return spec;
};
const ok = (s: ParamSpec, t: string) => checkComponent(s, t) === undefined;

describe('sun (spec: solstice-format.md#sun)', () => {
  it('dni in ]0, INF)', () => {
    expect([ok(p(SUN, 'dni'), '0'), ok(p(SUN, 'dni'), '1000')]).toEqual([false, true]);
  });
  it('pillbox half_angle in ]0, 90]', () => {
    const s = p(SUN_SHAPES.pillbox, 'half_angle');
    expect(['0', '0.2664', '90', '90.1'].map((t) => ok(s, t))).toEqual([false, true, true, false]);
  });
  it('gaussian std_dev in ]0, 90], as the parser enforces (D13)', () => {
    const s = p(SUN_SHAPES.gaussian, 'std_dev');
    expect(['0', '0.2', '90', '120'].map((t) => ok(s, t))).toEqual([false, true, true, false]);
  });
  it('buie csr in [1e-6, 0.849]', () => {
    const s = p(SUN_SHAPES.buie, 'csr');
    expect(['0', '1e-6', '0.849', '0.85'].map((t) => ok(s, t))).toEqual([false, true, true, false]);
  });
});

describe('material (spec: solstice-format.md#material)', () => {
  it('reflectivity and slope_error in [0, 1]', () => {
    for (const s of [
      p(MATERIAL_SCHEMAS.mirror, 'reflectivity'),
      p(MATERIAL_SCHEMAS.mirror, 'slope_error'),
      p(MATERIAL_SCHEMAS.matte, 'reflectivity'),
    ]) {
      expect(['-0.1', '0', '1', '1.01'].map((t) => ok(s, t))).toEqual([false, true, true, false]);
    }
  });
  it('microfacet is BECKMANN (default) or PILLBOX', () => {
    const s = p(MATERIAL_SCHEMAS.mirror, 'microfacet');
    expect(s.default).toBe('BECKMANN');
    expect(['BECKMANN', 'PILLBOX', 'beckmann', 'GGX'].map((t) => ok(s, t))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  it('thin_dielectric thickness in [0, INF)', () => {
    const s = p(MATERIAL_SCHEMAS.thin_dielectric, 'thickness');
    expect(['-1', '0', '0.01'].map((t) => ok(s, t))).toEqual([false, true, true]);
  });
  it('thin_dielectric thickness is required', () => {
    // The media are structured parameters, read elsewhere: an empty mapping here.
    const doc = parseDocument('{}', PARSE_OPTIONS);
    const r = readParams(doc, doc.contents as YAMLMap, MATERIAL_SCHEMAS.thin_dielectric, 'thin');
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'thin: missing required parameter `thickness`',
    ]);
  });
  it('reads a mtl-data spectrum list as structured, not as an invalid real', () => {
    const doc = parseDocument(
      '{reflectivity: [{wavelength: 0.3, data: 0.9}], slope_error: 0}',
      PARSE_OPTIONS,
    );
    const map = doc.contents as YAMLMap;
    const r = readParams(doc, map, MATERIAL_SCHEMAS.mirror, 'mirror');
    expect(r.diagnostics).toEqual([]);
    expect(r.values).toEqual({ slope_error: 0, microfacet: 'BECKMANN' });
    expect(readField(map, ['reflectivity'], p(MATERIAL_SCHEMAS.mirror, 'reflectivity'))).toEqual({
      kind: 'structured',
      what: 'a spectrum',
    });
  });
  it('rejects an unknown microfacet word', () => {
    const doc = parseDocument('{reflectivity: 1, slope_error: 0, microfacet: GGX}', PARSE_OPTIONS);
    const r = readParams(doc, doc.contents as YAMLMap, MATERIAL_SCHEMAS.mirror, 'mirror');
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'mirror: `microfacet` must be one of BECKMANN, PILLBOX',
    ]);
  });
});

const SCENE = `- sun: {dni: 1000, buie: {csr: 0.1}}
- material: &mirror {mirror: {reflectivity: 0.9, slope_error: 0.002}}
- material: &two
    front: {matte: {reflectivity: 0.5}}
    back: {virtual: ""}
- geometry: &g
    - material: *mirror
      plane: {clip: [{operation: AND, circle: {radius: 1}}]}
    - material: {front: {thin_dielectric: {thickness: 0.01, medium_i: {refractive_index: 1, extinction: 0}, medium_t: {refractive_index: 1.5, extinction: 0}}}, back: *mirror}
      cuboid: {size: [1, 1, 1]}
`;

describe('carriedKeys (spec: solstice-format.md#material)', () => {
  it('keeps the parameters both descriptors define', () => {
    expect(carriedKeys('mirror', 'matte')).toEqual(['reflectivity', 'normal_map']);
    expect(carriedKeys('matte', 'mirror')).toEqual(['reflectivity', 'normal_map']);
    expect(carriedKeys('thin_dielectric', 'dielectric')).toEqual([
      'medium_i',
      'medium_t',
      'normal_map',
    ]);
    expect(carriedKeys('mirror', 'thin_dielectric')).toEqual(['normal_map']);
  });
  it('keeps nothing to or from `virtual`', () => {
    expect(carriedKeys('mirror', 'virtual')).toEqual([]);
    expect(carriedKeys('virtual', 'matte')).toEqual([]);
  });
});

describe('formSections for sun and materials', () => {
  const doc = parseDocument(SCENE, PARSE_OPTIONS);
  const titles = (kind: 'sun' | 'material' | 'object', id: string) =>
    formSections(kind, locate(doc, id)?.node, doc).map((s) => [s.title, s.prefix.join('.')]);

  it('gives a point-source sun a shape selector', () => {
    const d = parseDocument('- sun: {dni: 1}\n', PARSE_OPTIONS);
    const s = formSections('sun', locate(d, '0/sun')?.node, d);
    expect(s.map((x) => [x.title, x.choice?.current, x.choice?.none])).toEqual([
      ['sun', undefined, undefined],
      ['sun shape', undefined, 'none (point source)'],
    ]);
  });
  it('gives the sun its dni and its shape', () => {
    expect(titles('sun', '0/sun')).toEqual([
      ['sun', ''],
      ['sun buie', 'buie'],
    ]);
  });
  it('gives a material its descriptor, or each side of a double-sided one', () => {
    // spec: #normal-map — each descriptor but `virtual` has its optional normal map.
    expect(titles('material', '1/material')).toEqual([
      ['mirror', 'mirror'],
      ['normal_map', 'mirror.normal_map'],
    ]);
    // `virtual` has no parameter: its section only holds the descriptor selector.
    expect(titles('material', '2/material')).toEqual([
      ['front: matte', 'front.matte'],
      ['front: normal_map', 'front.matte.normal_map'],
      ['back: virtual', 'back.virtual'],
    ]);
  });
  it('adds the material of an object, keeping the path through its alias', () => {
    expect(titles('object', '3/geometry/0')).toEqual([
      ['plane', 'plane'],
      ['material', '(material)'],
      ['mirror', 'material.mirror'],
      ['normal_map', 'material.mirror.normal_map'],
      ['Object transform', 'transform'],
    ]);
    const base = locate(doc, '3/geometry/0')?.node;
    if (!isMap(base)) throw new Error('object');
    expect(
      readField(
        base,
        ['material', 'mirror', 'reflectivity'],
        p(MATERIAL_SCHEMAS.mirror, 'reflectivity'),
      ),
    ).toMatchObject({ kind: 'alias', alias: 'mirror' });
  });
  it('handles a double-sided object material with an aliased side', () => {
    expect(titles('object', '3/geometry/1')).toEqual([
      ['cuboid', 'cuboid'],
      ['material', '(material)'],
      ['front: thin_dielectric', 'material.front.thin_dielectric'],
      ['front: medium_i', 'material.front.thin_dielectric.medium_i'],
      ['front: medium_t', 'material.front.thin_dielectric.medium_t'],
      ['front: normal_map', 'material.front.thin_dielectric.normal_map'],
      ['back: mirror', 'material.back.mirror'],
      ['back: normal_map', 'material.back.mirror.normal_map'],
      ['Object transform', 'transform'],
    ]);
  });
});
