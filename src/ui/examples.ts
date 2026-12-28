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
 *
 * Titles: the kind of plant, its name or what it is, its size, its mirrors (the
 * objects with a mirror side); the same kinds together. Origin and authors are in the header of each file.
 */
export const EXAMPLES: readonly Example[] = [
  {
    id: 'heliostat-field',
    title: 'Solar tower: small demo, 2 heliostats, 2 mirrors',
    load: () =>
      files({
        'heliostat-field.yaml': import('../../examples/heliostat-field.yaml?raw'),
        'assets/control-room.stl': import('../../examples/assets/control-room.stl?raw'),
      }),
  },
  // By PROMES-CNRS, GPL v3 or later: sources and authors in each file's header.
  {
    id: 'solar-tower',
    title: 'Solar tower: phyllotaxis field, 393 heliostats, 393 mirrors',
    load: () => files({ 'solar-tower.yaml': import('../../examples/solar-tower.yaml?raw') }),
  },
  // Written by scripts/themis.ts from a published note.
  {
    id: 'themis',
    title: 'Solar tower: Thémis, 107 heliostats, 5,564 mirrors',
    load: () => files({ 'themis.yaml': import('../../examples/themis.yaml?raw') }),
  },
  // From the benchmark of Tonatiuh++, CC BY 4.0: source and changes in the file's header.
  {
    id: 'pentagonal-field',
    title: 'Solar tower: pentagonal mirrors, 1,971 heliostats, 1,971 mirrors',
    load: () =>
      files({ 'pentagonal-field.yaml': import('../../examples/pentagonal-field.yaml?raw') }),
  },
  // Written by scripts/odeillo.ts from published plans.
  {
    id: 'odeillo',
    title: 'Solar furnace: Odeillo, 63 heliostats, 20,666 mirrors',
    load: () => files({ 'odeillo.yaml': import('../../examples/odeillo.yaml?raw') }),
  },
  // From a scene of Tonatiuh, GPL v3 or later: source and changes in the file's header.
  {
    id: 'nrel-furnace',
    title: 'Solar furnace: NREL, 1 heliostat, 26 mirrors',
    load: () => files({ 'nrel-furnace.yaml': import('../../examples/nrel-furnace.yaml?raw') }),
  },
  // Written for the app: the answers are known.
  {
    id: 'parabolic-dish',
    title: 'Parabolic dish: ideal dish, 1 module, 1 mirror',
    load: () => files({ 'parabolic-dish.yaml': import('../../examples/parabolic-dish.yaml?raw') }),
  },
  // By PROMES-CNRS, GPL v3 or later: sources and authors in each file's header.
  {
    id: 'microsolr',
    title: 'Parabolic troughs: MICROSOL-R, 3 modules, 3 mirrors',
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
    title: 'Linear Fresnel: one line, 4 modules, 408 mirrors',
    load: () =>
      files({
        'linear-fresnel.yaml': import('../../examples/linear-fresnel.yaml?raw'),
        'assets/linear-fresnel/dampers.stl':
          import('../../examples/assets/linear-fresnel/dampers.stl?raw'),
      }),
  },
];
