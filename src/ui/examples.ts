import type { Example } from '../app/options';
import type { InputFile } from '../app/store';

type Raw = Promise<{ default: string }>;

const files = async (raw: Record<string, Raw>): Promise<InputFile[]> =>
  Promise.all(
    Object.entries(raw).map(async ([path, text]) => ({
      path: `examples/${path}`,
      blob: new Blob([(await text).default]),
    })),
  );

/**
 * The scenes of _Load example_, bundled verbatim (`?raw`) so that they need no
 * local files. Each is a chunk of its own, loaded when chosen: the CAD parts
 * of the real installations weigh more than the editor's own code. Imported by
 * the standalone app only (`main.tsx`), so that the library does not hold them.
 */
export const EXAMPLES: readonly Example[] = [
  {
    id: 'heliostat-field',
    title: 'Two heliostats and a tower',
    load: () =>
      files({
        'heliostat-field.yaml': import('../../examples/heliostat-field.yaml?raw'),
        'assets/control-room.stl': import('../../examples/assets/control-room.stl?raw'),
      }),
  },
  // By PROMES-CNRS, GPL v3 or later: sources and authors in each file's header.
  {
    id: 'microsolr',
    title: 'MICROSOL-R parabolic troughs (PROMES-CNRS)',
    load: () =>
      files({
        'microsolr.yaml': import('../../examples/microsolr.yaml?raw'),
        'assets/microsolr/pylon.stl': import('../../examples/assets/microsolr/pylon.stl?raw'),
        'assets/microsolr/support-tube.stl':
          import('../../examples/assets/microsolr/support-tube.stl?raw'),
      }),
  },
  {
    id: 'linear-fresnel',
    title: 'Linear Fresnel (PROMES-CNRS)',
    load: () =>
      files({
        'linear-fresnel.yaml': import('../../examples/linear-fresnel.yaml?raw'),
        'assets/linear-fresnel/dampers.stl':
          import('../../examples/assets/linear-fresnel/dampers.stl?raw'),
      }),
  },
  {
    id: 'solar-tower',
    title: 'Solar tower, 393 heliostats (PROMES-CNRS)',
    load: () => files({ 'solar-tower.yaml': import('../../examples/solar-tower.yaml?raw') }),
  },
  // Written by scripts/odeillo.ts from published plans.
  {
    id: 'odeillo',
    title: 'Odeillo solar furnace, 20,666 mirrors',
    load: () => files({ 'odeillo.yaml': import('../../examples/odeillo.yaml?raw') }),
  },
  // Written by scripts/themis.ts from a published note.
  {
    id: 'themis',
    title: 'Thémis solar tower, 107 heliostats',
    load: () => files({ 'themis.yaml': import('../../examples/themis.yaml?raw') }),
  },
];
