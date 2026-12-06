import { describe, expect, it } from 'vitest';
import { loadYaml } from '../src/yaml/load';
import { aliasUsage } from '../src/yaml/aliases';
import { readExample, readFixture } from './helpers';

describe('loadYaml', () => {
  it('parses the heliostat example without diagnostics', () => {
    const { doc, diagnostics } = loadYaml(readExample('heliostat-field.yaml'));
    expect(diagnostics).toEqual([]);
    const js = doc.toJS() as Record<string, unknown>[];
    expect(js.map((item) => Object.keys(item)[0])).toEqual([
      'sun',
      'material',
      'material',
      'geometry',
      'entity',
      'template',
      'entity',
      'entity',
      'entity',
    ]);
  });

  it('parses as YAML 1.1 (spec: solstice-format.md#yaml-dialect)', () => {
    // In YAML 1.1 `on` is a boolean; in 1.2 core it is a string.
    const { doc } = loadYaml('- flag: on\n');
    expect(doc.toJS()).toEqual([{ flag: true }]);
  });

  it('counts alias usages per anchor', () => {
    const usage = aliasUsage(loadYaml(readExample('heliostat-field.yaml')).doc);
    expect(usage.get('heliostat')).toBe(2);
    expect(usage.get('facet')).toBe(1);
    expect(usage.get('concrete')).toBe(2);
    expect(usage.get('mirror')).toBe(1);
  });

  it('reports syntax errors with positions instead of throwing', () => {
    const { diagnostics } = loadYaml(readFixture('invalid-syntax.yaml'));
    const errors = diagnostics.filter((d) => d.severity === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]?.line).toBeGreaterThan(1);
    expect(errors[0]?.range).toBeDefined();
  });

  it('rejects duplicate keys like Solstice (spec: solstice-format.md#yaml-dialect)', () => {
    const { diagnostics } = loadYaml('- sun: {dni: 1, dni: 2}\n');
    expect(diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('warns on multi-document streams (OPEN_QUESTIONS Q11)', () => {
    const { diagnostics } = loadYaml('- sun: {dni: 1}\n---\n- sun: {dni: 2}\n');
    expect(diagnostics.map((d) => d.severity)).toEqual(['warning']);
  });

  it('loads an empty file', () => {
    const { doc, diagnostics } = loadYaml('');
    expect(doc.contents).toBeNull();
    expect(diagnostics).toEqual([]);
  });
});
