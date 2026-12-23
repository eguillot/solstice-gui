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
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.ya?ml$/.test(f))
      .map((f) => join(dir, f)),
  );
}

/**
 * How many cases a property test runs on `text` when each one parses the
 * whole file again: all of them, or a few for a large scene (the real
 * installations of `examples/`), where all of them would take minutes.
 */
export function maxCases(text: string): number {
  return text.length < 50_000 ? Infinity : Math.ceil(1_000_000 / text.length);
}

/** Timeout (ms) of the tests using `maxCases`: a parse of the largest scene takes 0.3 s, more on a busy machine. */
export const LARGE_SCENE_TIMEOUT = 30_000;
