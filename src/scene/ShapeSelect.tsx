import { useThree } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import { useAppStoreApi } from '../app/storeContext';
import type { BatchItem } from './batches';
import { middles, rectangle, seenIn, type Point } from './shape';

/** What a drag does in the view while several heliostats are being selected. */
export interface ShapeTool {
  shape: 'rectangle' | 'lasso';
  /** Takes out of the selection instead of adding to it; Shift does the other. */
  removes: boolean;
}

/** Pixels from the press under which it is a click (`endsDrag`). */
const CLICK = 5;

/**
 * Draws a shape with the left button or one finger, and selects the heliostats
 * whose middle is in it. Two fingers, the wheel and the right button still move
 * the camera (Navigation.tsx).
 */
export function ShapeSelect({
  items,
  tool,
  outline,
}: {
  items: readonly Pick<BatchItem, 'id' | 'mesh' | 'world'>[];
  tool: ShapeTool;
  /** The shape, drawn over the view: changed here, not through React, at each move. */
  outline: RefObject<SVGPolygonElement | null>;
}) {
  const camera = useThree((s) => s.camera);
  const element = useThree((s) => s.gl.domElement);
  const store = useAppStoreApi();
  const latest = useRef({ items, tool });
  useEffect(() => {
    latest.current = { items, tool };
  });

  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const pressed = new Set<number>();
    let path: Point[] | null = null;
    let moved = false;
    /** The click that ends a shape is not one: a lasso can end where it starts. */
    let drew = false;

    const at = (e: PointerEvent): Point => {
      const { left, top } = element.getBoundingClientRect();
      return { x: e.clientX - left, y: e.clientY - top };
    };
    const corners = (points: readonly Point[]) => {
      const [first, last] = [points[0], points.at(-1)];
      if (!first || !last) return [];
      return latest.current.tool.shape === 'rectangle' ? rectangle(first, last) : points;
    };
    const show = (points: readonly Point[]) =>
      outline.current?.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
    const stop = () => {
      path = null;
      moved = false;
      show([]);
    };
    const select = (shape: readonly Point[], other: boolean) => {
      const { items, tool } = latest.current;
      const list = store.getState().file?.field?.list ?? [];
      const places = middles(items, new Set(list.map((h) => h.id)));
      const size = { width: element.clientWidth, height: element.clientHeight };
      camera.updateMatrixWorld();
      store.getState().pick(seenIn(places, shape, camera, size), {
        mode: tool.removes === other ? 'add' : 'remove',
      });
    };

    element.addEventListener(
      'pointerdown',
      (e) => {
        drew = false;
        pressed.add(e.pointerId);
        stop(); // a second finger moves the camera
        if (pressed.size > 1 || e.button !== 0) return;
        element.setPointerCapture(e.pointerId);
        path = [at(e)];
      },
      { signal },
    );
    element.addEventListener(
      'pointermove',
      (e) => {
        const first = path?.[0];
        if (!path || !first) return;
        const point = at(e);
        moved ||= Math.hypot(point.x - first.x, point.y - first.y) > CLICK;
        if (!moved) return;
        path.push(point);
        show(corners(path));
      },
      { signal },
    );
    element.addEventListener(
      'pointerup',
      (e) => {
        pressed.delete(e.pointerId);
        if (path && moved) {
          drew = true;
          select(corners(path), e.shiftKey);
        }
        stop();
      },
      { signal },
    );
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      element.addEventListener(
        type,
        (e) => {
          if (pressed.delete(e.pointerId)) stop();
        },
        { signal },
      );
    }
    element.addEventListener(
      'click',
      (e) => {
        if (drew) e.stopPropagation(); // before react-three-fiber, which listens around the view
        drew = false;
      },
      { signal },
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && path) stop();
      },
      { signal },
    );
    return () => {
      listeners.abort();
      stop();
    };
  }, [camera, element, store, outline]);
  return null;
}
