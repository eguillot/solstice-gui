import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Layout by the size of the app's own container, not the window: the GUI is
 * meant to be embedded (e.g. in solstice-web), where it may get a fraction of
 * a large screen.
 */
export type LayoutSize = 'compact' | 'medium' | 'wide';
/** Which panes get the space: text panes, 3D view, or both side by side. */
export type Focus = 'text' | 'both' | '3d';

/** Container widths (CSS px) where the layout changes. */
export const COMPACT_MAX_WIDTH = 700;
export const MEDIUM_MAX_WIDTH = 1100;
/** Below this height (a phone in landscape) side-by-side panes do not fit either. */
export const COMPACT_MAX_HEIGHT = 500;

export function layoutSize(width: number, height: number): LayoutSize {
  if (width < COMPACT_MAX_WIDTH || height < COMPACT_MAX_HEIGHT) return 'compact';
  return width < MEDIUM_MAX_WIDTH ? 'medium' : 'wide';
}

/**
 * Areas the editor may show (the `panes` option): the left panel (tree), the
 * 3D view, the right panel (properties and/or YAML).
 */
export interface Areas {
  left: boolean;
  view: boolean;
  right: boolean;
}

export const ALL_AREAS: Areas = { left: true, view: true, right: true };

/**
 * Focus actually shown. On a compact layout panes cannot sit side by side:
 * `both` shows the 3D view. Without a 3D view only text is left, without text
 * panes only the 3D view.
 */
export function effectiveFocus(focus: Focus, size: LayoutSize, areas: Areas = ALL_AREAS): Focus {
  if (!areas.view) return 'text';
  if (!areas.left && !areas.right) return '3d';
  return size === 'compact' && focus === 'both' ? '3d' : focus;
}

/** The focus switch is offered only when there is a choice. */
export function canSwitchFocus(areas: Areas): boolean {
  return areas.view && (areas.left || areas.right);
}

/**
 * CSS grid template of the editor for a size, an effective focus and the
 * areas shown: toolbar on top, diagnostics at the bottom.
 */
export function gridTemplate(size: LayoutSize, focus: Focus, areas: Areas = ALL_AREAS): string {
  const rows = (cells: string[][], heights: string[], columns: string[]) =>
    [
      `'${cells[0]?.map(() => 'toolbar').join(' ')}' auto`,
      ...cells.map((r, i) => `'${r.join(' ')}' ${heights[i]}`),
      `'${cells[0]?.map(() => 'diag').join(' ')}' auto / ${columns.join(' ')}`,
    ].join(' ');
  const fill = 'minmax(0, 1fr)';
  const text = [areas.left && 'left', areas.right && 'right'].filter(
    (a): a is string => typeof a === 'string',
  );
  if (focus === '3d' || text.length === 0) return rows([['view']], [fill], [fill]);
  if (focus === 'text') {
    if (text.length === 1 || size !== 'compact')
      return rows(
        [text],
        [fill],
        text.map(() => fill),
      );
    return rows([['left'], ['right']], [fill, fill], [fill]); // stacked
  }
  // both: text panes beside the 3D view.
  if (size === 'medium') {
    const col =
      text.length === 2
        ? [
            ['left', 'view'],
            ['right', 'view'],
          ]
        : [[text[0] ?? '', 'view']];
    return rows(
      col,
      col.map(() => fill),
      ['280px', fill],
    );
  }
  const cells = [...(areas.left ? ['left'] : []), 'view', ...(areas.right ? ['right'] : [])];
  const widths = [...(areas.left ? ['300px'] : []), fill, ...(areas.right ? ['340px'] : [])];
  return rows([cells], [fill], widths);
}

/**
 * Whether the 3D view is too low for controls laid over it, as on a phone on
 * its side: they go to the bar at the bottom (`Viewport.tsx`).
 */
export const controlsInBar = (height: number, focus: Focus) =>
  height < COMPACT_MAX_HEIGHT && focus === '3d';

/**
 * Layout size of the element, and its height, updated when it is resized. Measured in a layout
 * effect, before the first paint, so a phone never flashes the wide layout.
 */
export function useLayoutSize(ref: RefObject<HTMLElement | null>): {
  size: LayoutSize;
  height: number;
} {
  const [box, setBox] = useState({ width: Infinity, height: Infinity });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setBox({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return { size: layoutSize(box.width, box.height), height: box.height };
}
