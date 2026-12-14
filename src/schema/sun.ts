import type { ParamSchema } from './params';

// spec: solstice-format.md#sun — `spectrum` (a data list) is edited elsewhere.
const POSITIVE = { value: 0, open: true } as const;

/** spec: solstice-format.md#sun — `dni` in ]0, INF), W/m². */
export const SUN: ParamSchema = {
  dni: { type: 'real', required: true, min: POSITIVE, spec: 'sun' },
};

/** spec: solstice-format.md#sun — at most one sun shape; none = point source. */
export const SUN_SHAPES = {
  pillbox: {
    half_angle: { type: 'real', required: true, min: POSITIVE, max: { value: 90 }, spec: 'sun' },
  },
  // D13: the parser bounds it to ]0, 90] (the man page says ]0, INF)).
  gaussian: {
    std_dev: { type: 'real', required: true, min: POSITIVE, max: { value: 90 }, spec: 'sun' },
  },
  buie: {
    csr: { type: 'real', required: true, min: { value: 1e-6 }, max: { value: 0.849 }, spec: 'sun' },
  },
} as const satisfies Record<string, ParamSchema>;

export type SunShape = keyof typeof SUN_SHAPES;
export const isSunShape = (k: string): k is SunShape => k in SUN_SHAPES;
