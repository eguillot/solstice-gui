import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FIXTURES = join(import.meta.dirname, 'fixtures');

/** Fixture as UTF-8 text, BOM preserved (same decoding as the app). */
export function readFixture(name: string): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(readFileSync(join(FIXTURES, name)));
}

export function yamlFixtures(): string[] {
  return readdirSync(FIXTURES).filter((f) => /\.ya?ml$/.test(f));
}
