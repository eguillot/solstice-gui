import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FIXTURES = join(import.meta.dirname, 'fixtures');
/** Demo scenes double as fixtures, so they cannot drift from the tests. */
export const EXAMPLES = join(import.meta.dirname, '..', 'examples');

/** Read as UTF-8 text, BOM preserved (same decoding as the app). */
function readText(path: string): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(readFileSync(path));
}

export function readFixture(name: string): string {
  return readText(join(FIXTURES, name));
}

export function readExample(name: string): string {
  return readText(join(EXAMPLES, name));
}

/** Absolute paths of every YAML fixture and example. */
export function yamlFiles(): string[] {
  return [FIXTURES, EXAMPLES].flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => /\.ya?ml$/.test(f))
      .map((f) => join(dir, f)),
  );
}
