import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allDiagnostics, createAppStore } from '../src/app/store';
import { setHeliostats } from '../src/edit/heliostats';
import { offStates } from '../src/scene/offStates';

/** ADR 0010: the heliostats of the open file and their states. */

const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');

async function open(text: string) {
  const store = createAppStore();
  await store.getState().openFiles([{ path: 'a.yaml', blob: new Blob([text]) }]);
  return store;
}

describe('the state of an object', () => {
  const of = offStates([
    { id: '1/entity', state: { state: 'standby' } },
    { id: '12/entity/children/0', state: { state: 'disabled' } },
    { id: '3/entity', state: null },
  ]);
  it('is that of the heliostat that holds it', () => {
    expect(of('1/entity/children/0/geometry/2')).toBe('standby');
    expect(of('12/entity/children/0/geometry/0')).toBe('disabled');
    expect(of('12/entity/children/01/geometry/0')).toBeUndefined();
    expect(of('12/entity/geometry/0')).toBeUndefined();
    expect(of('3/entity/geometry/0')).toBeUndefined();
  });
});

describe('the open file', () => {
  it('has its heliostats, and a state changes in one step, without reading the original again', async () => {
    const store = await open(FIXTURE);
    const field = store.getState().file?.field;
    if (!field) throw new Error('no heliostats');
    const ids = field.list.map((h) => h.id);
    const { patches } = setHeliostats(field, ids, { state: 'disabled', normal: [0, 0, 1] });
    store.getState().edit(patches, { label: 'Disable' });
    const off = store.getState().file?.field;
    expect(off?.list.every((h) => h.state?.state === 'disabled')).toBe(true);
    expect(off?.doc).toBe(field.doc);
    store.getState().undo();
    expect(store.getState().file?.yaml.text).toBe(FIXTURE);
    expect(store.getState().file?.field?.list.every((h) => h.state === null)).toBe(true);
  });

  it('says when heliostats that are off cannot be turned on again', async () => {
    const store = await open(`- sun: {dni: 1}
# solstice-gui: disabled, up. Original:
#|- entity: {name: a, zx_pivot: {target: [}
- entity: {name: a}
# solstice-gui: end
`);
    const { file } = store.getState();
    if (!file) throw new Error('no file');
    expect(file.field).toBeUndefined();
    expect(allDiagnostics(file)).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        message: expect.stringContaining('cannot be turned on again') as unknown,
      }),
    );
  });
});
