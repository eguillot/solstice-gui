import { isScalar, isSeq, type Document } from 'yaml';
import {
  circleContour,
  isSelfIntersecting,
  type Polyclip,
  type Vec2,
} from '../geometry/clip/polyclip';
import { realOf } from '../yaml/numbers';
import { deref, getValue, keysOf, nodeRange } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { asMap, readParams, type ParamSchema, type ParamSpec } from './params';

const SPEC = 'clip';

/** spec: solstice-format.md#clip — `circle` contour. */
export const CIRCLE: ParamSchema = {
  radius: {
    help: 'Radius of the circle.',
    type: 'real',
    unit: 'length',
    required: true,
    min: { value: 0, open: true },
    spec: SPEC,
  },
  center: {
    help: "Centre of the circle, in the shape's {X, Y} plane.",
    type: 'real2',
    unit: 'length',
    default: [0, 0],
    spec: SPEC,
  },
  segments: {
    help: 'Number of segments that approximate the circle.',
    type: 'int',
    min: { value: 3 },
    max: { value: 4096 },
    default: 64,
    spec: SPEC,
  },
};

/** spec: solstice-format.md#clip — `operation`, required. */
export const OPERATION: ParamSpec = {
  help: 'AND keeps the part of the surface inside the contour, SUB removes it.',
  type: 'enum',
  values: ['AND', 'SUB'],
  required: true,
  spec: SPEC,
};

/** At most 16 polyclips per shape: `MAX_POLYCLIPS` in Solstice `src/solstice_object.c`. */
export const MAX_POLYCLIPS = 16;

export interface ClipResult {
  clips: Polyclip[];
  diagnostics: Diagnostic[];
}

/**
 * Read a `clip` polyclip list (spec: solstice-format.md#clip). Errors follow
 * the parser (`solparser_geometry.c`); a self-intersecting polygon is only a
 * warning (Solstice accepts it and applies the even-odd rule).
 */
export function readClips(doc: Document, raw: unknown, context: string): ClipResult {
  const clips: Polyclip[] = [];
  const diagnostics: Diagnostic[] = [];
  const report = (severity: Diagnostic['severity'], message: string, node: unknown) => {
    const d: Diagnostic = { severity, message: `${context}: ${message}`, spec: SPEC };
    const range = nodeRange(node);
    if (range) d.range = range;
    diagnostics.push(d);
  };

  const { node: list } = deref(doc, raw);
  if (!isSeq(list)) {
    report('error', '`clip` must be a list of polyclips', list ?? raw);
    return { clips, diagnostics };
  }
  if (list.items.length > MAX_POLYCLIPS) {
    report('error', `too many polyclips (${list.items.length} > ${MAX_POLYCLIPS})`, list);
  }

  list.items.forEach((item, i) => {
    const where = `${context} clip[${i}]`;
    const { map, diagnostics: d } = asMap(doc, item, where, SPEC);
    diagnostics.push(...d);
    if (!map) return;
    const keys = keysOf(map);
    for (const k of keys) {
      if (!['operation', 'circle', 'vertices'].includes(k))
        report('error', `clip[${i}]: unknown parameter \`${k}\``, map);
    }

    const opNode = deref(doc, getValue(map, 'operation')).node;
    const op = isScalar(opNode) ? opNode.value : undefined;
    if (opNode === undefined)
      report('error', `clip[${i}]: missing required parameter \`operation\``, map);
    else if (op !== 'AND' && op !== 'SUB')
      report('error', `clip[${i}]: \`operation\` must be one of AND, SUB`, opNode);

    const hasCircle = keys.includes('circle');
    const hasVertices = keys.includes('vertices');
    let contour: Vec2[] | undefined;
    if (hasCircle && hasVertices) {
      report('error', `clip[${i}]: \`circle\` and \`vertices\` are exclusive`, map);
    } else if (!hasCircle && !hasVertices) {
      report('error', `clip[${i}]: missing contour (\`circle\` or \`vertices\`)`, map);
    } else if (hasCircle) {
      const c = asMap(doc, getValue(map, 'circle'), `${where} circle`, SPEC);
      diagnostics.push(...c.diagnostics);
      if (c.map) {
        const r = readParams(doc, c.map, CIRCLE, `${where} circle`);
        diagnostics.push(...r.diagnostics);
        const { radius, center, segments } = r.values;
        if (typeof radius === 'number' && Array.isArray(center) && typeof segments === 'number') {
          contour = circleContour(radius, [center[0] ?? 0, center[1] ?? 0], segments);
        }
      }
    } else {
      const vNode = deref(doc, getValue(map, 'vertices')).node;
      contour = readVertices(doc, vNode, (m, n) => report('error', `clip[${i}]: ${m}`, n));
      if (contour && isSelfIntersecting(contour)) {
        report(
          'warning',
          `clip[${i}]: self-intersecting polygon (not checked by Solstice; the even-odd rule applies)`,
          vNode,
        );
      }
    }
    if (contour && (op === 'AND' || op === 'SUB')) {
      const range = nodeRange(map);
      clips.push(range ? { operation: op, contour, range } : { operation: op, contour });
    }
  });
  return { clips, diagnostics };
}

function readVertices(
  doc: Document,
  node: unknown,
  err: (message: string, node: unknown) => void,
): Vec2[] | undefined {
  if (!isSeq(node)) {
    err('`vertices` must be a list of [x, y]', node);
    return undefined;
  }
  if (node.items.length < 3) {
    err('`vertices` needs at least 3 vertices', node);
    return undefined;
  }
  const out: Vec2[] = [];
  for (const it of node.items) {
    const { node: v } = deref(doc, it);
    const xy = isSeq(v) ? v.items.map((c) => deref(doc, c).node) : [];
    // Read from the scalar text as Solstice does (strtod, Q13).
    const [x, y] = xy.map((c) => (isScalar(c) ? realOf(c) : undefined));
    if (xy.length !== 2 || x === undefined || y === undefined || !isFinite(x) || !isFinite(y)) {
      err('each vertex must be a list of 2 numbers', v ?? it);
      return undefined;
    }
    out.push([x, y]);
  }
  return out;
}
