import { describe, expect, it } from 'vitest';
import { buildSceneModel } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';
import { readFixture } from './helpers';

const SUN = '- sun: {dni: 1000}\n';
const diags = (text: string) =>
  buildSceneModel(loadYaml(text).doc).diagnostics.filter((d) => d.severity !== 'info');
const errors = (text: string) =>
  diags(text)
    .filter((d) => d.severity === 'error')
    .map((d) => d.message);
/** Errors of a scene with a sun and one object whose material is `mtl`. */
const withMaterial = (mtl: string) =>
  errors(
    `${SUN}- entity: {name: e, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: ${mtl}}]}\n`,
  );
const AIR = '{refractive_index: 1, extinction: 0}';

describe('spectrum data lists (spec: solstice-format.md#spectrum)', () => {
  it('accepts the fixture without a diagnostic', () => {
    expect(diags(readFixture('media-spectra.yaml'))).toEqual([]);
  });

  it('needs wavelength and data, both in [0, INF)', () => {
    expect(errors('- sun: {dni: 1, spectrum: [{wavelength: 0.5}]}\n')).toEqual([
      'sun: `spectrum`[0]: missing required parameter `data`',
    ]);
    expect(errors('- sun: {dni: 1, spectrum: [{wavelength: -1, data: 1}]}\n')).toEqual([
      'sun: `spectrum`[0]: `wavelength` = -1 is out of ]0, INF)',
    ]);
    expect(errors('- sun: {dni: 1, spectrum: [{wavelength: 1, data: 1, unit: nm}]}\n')).toEqual([
      'sun: `spectrum`[0]: unknown parameter `unit`',
    ]);
  });

  it('needs a wavelength in ]0, INF) (D14: the man page says [0, INF))', () => {
    expect(errors('- sun: {dni: 1, spectrum: [{wavelength: 0, data: 1}]}\n')).toEqual([
      'sun: `spectrum`[0]: `wavelength` = 0 is out of ]0, INF)',
    ]);
  });

  // Q16: the parser accepts `[]`, ssol_spectrum_setup rejects it (RES_BAD_ARG).
  it('rejects an empty list, which the parser accepts but Star-Sol does not', () => {
    const d = diags('- sun: {dni: 1, spectrum: []}\n');
    expect(d.map((x) => [x.severity, x.message])).toEqual([
      ['error', 'sun: `spectrum`: an empty spectrum (Solstice rejects 0 wavelengths)'],
    ]);
  });

  it('takes the items in any order, but each wavelength once', () => {
    expect(
      errors('- sun: {dni: 1, spectrum: [{wavelength: 2, data: 1}, {wavelength: 1, data: 1}]}\n'),
    ).toEqual([]);
    expect(
      errors(
        '- sun: {dni: 1, spectrum: [{wavelength: 1, data: 1}, {wavelength: 2, data: 1}, {wavelength: 1.0, data: 2}]}\n',
      ),
    ).toEqual(['sun: `spectrum`[2]: duplicated wavelength 1 (also at [0])']);
  });

  it('is a list of mappings', () => {
    expect(errors('- sun: {dni: 1, spectrum: {wavelength: 1, data: 1}}\n')).toEqual([
      'sun: `spectrum`: expected a list of {wavelength, data}',
    ]);
    expect(errors('- sun: {dni: 1, spectrum: [1]}\n')).toEqual([
      'sun: `spectrum`[0]: expected a mapping',
    ]);
  });

  it('bounds the data of a `<mtl-data>` list like the scalar (reflectivity in [0, 1])', () => {
    expect(
      withMaterial(
        '{matte: {reflectivity: [{wavelength: 1, data: 0.5}, {wavelength: 2, data: 1.2}]}}',
      ),
    ).toEqual(['e material matte: `reflectivity`[1]: `data` = 1.2 is out of [0, 1]']);
    expect(withMaterial('{matte: {reflectivity: {wavelength: 1, data: 0.5}}}')).toEqual([
      'e material matte: `reflectivity`: expected a list of {wavelength, data}',
    ]);
  });

  it('checks an unused top-level spectrum, as warnings (deferred, spec: #top-level)', () => {
    const d = diags(`${SUN}- spectrum: &s [{wavelength: 1}]\n`);
    expect(d.map((x) => [x.severity, x.message])).toEqual([
      [
        'warning',
        'unused spectrum (Solstice does not read it): spectrum &s[0]: missing required parameter `data`',
      ],
    ]);
  });

  it('checks a used spectrum with the bounds of its use', () => {
    const text = `${SUN}- spectrum: &s [{wavelength: 1, data: 2}]\n`;
    expect(errors(text)).toEqual([]);
    expect(
      errors(
        `${text}- entity: {name: e, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: {matte: {reflectivity: *s}}}]}\n`,
      ),
    ).toEqual(['e material matte: `reflectivity`[0]: `data` = 2 is out of [0, 1]']);
  });
});

describe('media (spec: solstice-format.md#medium)', () => {
  const dielectric = (mi: string, mt = AIR) =>
    withMaterial(`{dielectric: {medium_i: ${mi}, medium_t: ${mt}}}`);

  it('needs a refractive index in ]0, INF) and an extinction in [0, INF)', () => {
    expect(dielectric('{extinction: 0}')).toEqual([
      'e material dielectric medium_i: missing required parameter `refractive_index`',
    ]);
    expect(dielectric('{refractive_index: 0, extinction: 0}')).toEqual([
      'e material dielectric medium_i: `refractive_index` = 0 is out of ]0, INF)',
    ]);
    expect(dielectric('{refractive_index: 1, extinction: -0.1}')).toEqual([
      'e material dielectric medium_i: `extinction` = -0.1 is out of [0, INF)',
    ]);
    expect(dielectric(`{refractive_index: 1, extinction: 0, density: 2}`)).toEqual([
      'e material dielectric medium_i: unknown parameter `density`',
    ]);
  });

  it('accepts a spectrum where a real may stand, with the same bounds', () => {
    expect(dielectric('{refractive_index: [{wavelength: 1, data: 0}], extinction: 0}')).toEqual([
      'e material dielectric medium_i: `refractive_index`[0]: `data` = 0 is out of ]0, INF)',
    ]);
  });

  it('checks a top-level medium even unused, and a shared one once', () => {
    const m = '- medium: &m {refractive_index: -1, extinction: 0}\n';
    const msg = 'medium &m: `refractive_index` = -1 is out of ]0, INF)';
    expect(errors(SUN + m)).toEqual([msg]);
    expect(
      errors(
        `${SUN}${m}- entity: {name: e, primary: 0, geometry: [{cuboid: {size: [1, 1, 1]}, material: {front: {dielectric: {medium_i: *m, medium_t: ${AIR}}}, back: {dielectric: {medium_i: ${AIR}, medium_t: *m}}}}]}\n`,
      ),
    ).toEqual([msg]);
  });
});

describe('atmosphere (spec: solstice-format.md#atmosphere)', () => {
  it('needs an extinction in [0, 1] (D6, Q4)', () => {
    expect(errors(`${SUN}- atmosphere: {}\n`)).toEqual([
      'atmosphere: missing required parameter `extinction`',
    ]);
    expect(errors(`${SUN}- atmosphere: {extinction: 1.5}\n`)).toEqual([
      'atmosphere: `extinction` = 1.5 is out of [0, 1]',
    ]);
    expect(errors(`${SUN}- atmosphere: {extinction: [{wavelength: 1, data: 2}]}\n`)).toEqual([
      'atmosphere: `extinction`[0]: `data` = 2 is out of [0, 1]',
    ]);
  });
});
