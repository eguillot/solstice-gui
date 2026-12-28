// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allDiagnostics, createAppStore } from '../src/app/store';
import { objectsOf } from '../src/scene/placement';
import { EXAMPLES } from '../src/ui/examples';
import { EXAMPLES as DIR } from './helpers';

// AUD-09: every scene of the Load example menu opens as it is on disk, with
// its STL files found and nothing to report.
// Odeillo (20,666 mirrors) takes 3 s alone: more than the default 5 s on a busy machine.
describe('Load example', { timeout: 20_000 }, () => {
  it.each(EXAMPLES.map((x) => [x.id, x] as const))('%s', async (id, example) => {
    const files = await example.load();
    for (const f of files) {
      const disk = readFileSync(join(DIR, '..', f.path));
      expect(Buffer.from(await f.blob.arrayBuffer()).equals(disk), f.path).toBe(true);
    }
    const store = createAppStore();
    await store.getState().openFiles(files);
    // Without one, an info says that the pivots are at rest.
    store.getState().setSun({ azimuth: 270, elevation: 40 });
    const { file } = store.getState();
    expect(file?.name).toContain(`${id}.yaml`);
    expect(file && allDiagnostics(file)).toEqual([]);
    // The number of mirrors in its name: the objects with a mirror side.
    const objects = objectsOf(file?.scene.roots ?? []);
    const mirrors = objects.filter((o) => [o.front, o.back].includes('mirror')).length;
    expect(example.title).toMatch(
      new RegExp(`, ${mirrors.toLocaleString('en')} mirror${mirrors > 1 ? 's' : ''}$`),
    );
  });
  it('names them all the same way: kind of plant, name, size, mirrors', () => {
    for (const { title } of EXAMPLES)
      expect(title).toMatch(/^[A-Z][^:]+: .+, [\d,]+ (heliostats?|modules?), [\d,]+ mirrors?$/);
  });
});
