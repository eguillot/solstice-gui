import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Move } from '../scene/flyControls';
import { deflection } from './deflection';

/** Holds an element with one pointer, until it is released anywhere. */
function useHold(onHold: (event: PointerEvent<HTMLElement>) => void, onRelease: () => void) {
  const held = useRef<number | null>(null);
  const release = (event: PointerEvent<HTMLElement>) => {
    if (held.current !== event.pointerId) return;
    held.current = null;
    onRelease();
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.preventDefault();
      if (held.current !== null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      held.current = event.pointerId;
      onHold(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (held.current === event.pointerId) onHold(event);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(), // long press
  };
}

/**
 * Joystick of the fly mode: a stick to move (forward, back, sideways) and two
 * buttons (up, down), while another finger, or the mouse, looks around.
 */
export function FlyPad({ onPush }: { onPush: (move: Move) => void }) {
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const push = useRef({ right: 0, forward: 0, up: 0, down: 0 });
  const latest = useRef(onPush);
  useEffect(() => {
    latest.current = onPush;
  });
  useEffect(() => () => latest.current([0, 0, 0]), []);

  const set = (change: Partial<typeof push.current>) => {
    const { right, forward, up, down } = Object.assign(push.current, change);
    onPush([right, up - down, forward]);
  };
  const stick = useHold(
    (event) => {
      const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
      const [dx, dy] = [event.clientX - left - width / 2, event.clientY - top - height / 2];
      const [right, forward] = deflection(dx, dy, width / 2);
      const shown = Math.min(1, width / 2 / (Math.hypot(dx, dy) || 1)) * 0.6;
      setKnob([dx * shown, dy * shown]);
      set({ right, forward });
    },
    () => {
      setKnob([0, 0]);
      set({ right: 0, forward: 0 });
    },
  );
  const up = useHold(
    () => set({ up: 1 }),
    () => set({ up: 0 }),
  );
  const down = useHold(
    () => set({ down: 1 }),
    () => set({ down: 0 }),
  );
  // Out of the Tab order: with a keyboard, the view's own keys do the same.
  return (
    <div className="sg-fly-pad">
      <div className="sg-fly-pad__stick" title="Move: forward, back, sideways" {...stick}>
        <span style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
      </div>
      <div className="sg-fly-pad__lifts">
        <button tabIndex={-1} aria-label="Up" title="Up" {...up}>
          ▲
        </button>
        <button tabIndex={-1} aria-label="Down" title="Down" {...down}>
          ▼
        </button>
      </div>
    </div>
  );
}
