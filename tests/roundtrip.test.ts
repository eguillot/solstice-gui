import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportYaml, loadYaml } from '../src/yaml/load';
import { yamlFiles } from './helpers';

// ADR 0002: load then export without edits must be byte-for-byte identical.
describe('YAML round trip', () => {
  it('has fixtures to test', () => {
    expect(yamlFiles().length).toBeGreaterThanOrEqual(4);
  });

  it.each(yamlFiles().map((p) => [basename(p), p]))('%s exports byte for byte', (_, path) => {
    const bytes = readFileSync(path);
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    const out = new TextEncoder().encode(exportYaml(loadYaml(text)));
    expect(Buffer.from(out).equals(bytes)).toBe(true);
  });

  it('preserves a BOM, CRLF line endings and odd formatting', () => {
    const text =
      '﻿# comment\r\n- sun: {dni:   1000}   # trailing\r\n- material: &m\r\n    matte: {reflectivity: 1.0}\r\n- entity: {name: "e", primary: 0, geometry: [{material: *m, cuboid: {size: [1,1,1]}}]}';
    expect(exportYaml(loadYaml(text))).toBe(text);
  });

  it('documents why Document.toString() is not used for export', () => {
    // Re-serialisation reformats flow collections and spacing: not faithful.
    const text = '- sun: {dni:   1000}\n- entity: {name: e, transform: {translation: [0,0,1]}}\n';
    expect(loadYaml(text).doc.toString()).not.toBe(text);
  });
});
