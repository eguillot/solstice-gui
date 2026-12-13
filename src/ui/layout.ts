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

/** On a compact layout panes cannot sit side by side: `both` shows the 3D view. */
export function effectiveFocus(focus: Focus, size: LayoutSize): Focus {
  return size === 'compact' && focus === 'both' ? '3d' : focus;
}

/**
 * Layout size of the element, updated when it is resized. Measured in a layout
 * effect, before the first paint, so a phone never flashes the wide layout.
 */
export function useLayoutSize(ref: RefObject<HTMLElement | null>): LayoutSize {
  const [size, setSize] = useState<LayoutSize>('wide');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize(layoutSize(el.clientWidth, el.clientHeight));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
