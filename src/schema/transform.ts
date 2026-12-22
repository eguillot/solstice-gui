import type { ParamSchema } from './params';

/** spec: solstice-format.md#transform — both keys optional, default zero. */
export const TRANSFORM: ParamSchema = {
  translation: {
    help: 'Offsets along the X, Y and Z axes, relative to the parent.',
    type: 'real3',
    unit: 'length',
    default: [0, 0, 0],
    spec: 'transform',
  },
  rotation: {
    help: 'Angles of the rotations around the X, Y and Z axes, relative to the parent.',
    steps: { normal: 15, coarse: 45, fine: 5 },
    type: 'real3',
    unit: '°',
    default: [0, 0, 0],
    spec: 'transform',
  },
};
