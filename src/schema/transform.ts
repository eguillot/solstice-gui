import type { ParamSchema } from './params';

/** spec: solstice-format.md#transform — both keys optional, default zero. */
export const TRANSFORM: ParamSchema = {
  translation: { type: 'real3', default: [0, 0, 0], spec: 'transform' },
  rotation: { type: 'real3', default: [0, 0, 0], spec: 'transform' },
};
