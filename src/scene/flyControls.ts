import { EventDispatcher, MathUtils, Vector3, type PerspectiveCamera } from 'three';

/**
 * Fly through the scene: the camera turns on itself and moves, where
 * OrbitControls keeps it around a point. Z up, the horizon level. Ported from
 * solstice-web's `flycontrols.js`, for the same gestures in both views:
 *
 *   drag, one finger          look around (the scene follows the pointer)
 *   wheel, pinch              forward and back, towards the pointer
 *   right drag, two fingers   slide sideways, up and down
 *   W A S D or arrows, E / Q  move, up / down, with the focus; Shift: faster
 *
 * The speeds are the same everywhere in the scene, near an object or far from
 * everything: they depend on its size only.
 */

/** Speeds, as shares of the scene's size (its diagonal), set by feel. */
const KEYS_PER_SECOND = 1 / 30;
/** With Shift. */
const FASTER = 5;
const WHEEL_PER_NOTCH = 1 / 100;
/** Per pixel of a right drag, or of the middle of two fingers. */
const SLIDE = 1 / 5000;
/** Per pixel between two fingers. */
const PINCH = 1 / 2000;

/** Pixels (or lines, or pages) the browsers tell for a notch of the wheel. */
const NOTCH = [100, 3, 1] as const;

const PITCH_MAX = MathUtils.degToRad(89);

type Move = readonly [right: number, up: number, forward: number];

/** Keys by place on the keyboard (`event.code`), whatever its layout. */
const KEYS: Readonly<Record<string, Move>> = {
  KeyW: [0, 0, 1],
  ArrowUp: [0, 0, 1],
  KeyS: [0, 0, -1],
  ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0],
  ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0],
  ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0],
  KeyQ: [0, -1, 0],
};

interface Point {
  x: number;
  y: number;
}

interface FlyEvents {
  /** The user is about to move the camera. */
  start: object;
  /** An image is needed. */
  change: object;
}

export class FlyControls extends EventDispatcher<FlyEvents> {
  /** Not used to fly: drei's `Bounds` keeps the point it frames in the controls. */
  readonly target = new Vector3();

  private readonly pointers = new Map<number, Point & { slide: boolean }>();
  private readonly keys = new Set<string>();
  private fast = false;
  private lastStep = 0;
  private readonly listeners = new AbortController();

  /** `size`: the scene's diagonal, which sets the speeds. */
  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly element: HTMLElement,
    private readonly size: () => number,
  ) {
    super();
    const { signal } = this.listeners;
    element.tabIndex = 0; // the keys need the focus
    element.style.touchAction = 'none'; // a finger moves the view, not the page
    element.addEventListener('pointerdown', (e) => this.down(e), { signal });
    element.addEventListener('pointermove', (e) => this.move(e), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      element.addEventListener(type, (e) => this.pointers.delete(e.pointerId), { signal });
    }
    element.addEventListener('wheel', (e) => this.wheel(e), { signal, passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    // The middle button slides: no automatic scrolling.
    element.addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault(), { signal });
    element.addEventListener('keydown', (e) => this.key(e), { signal });
    element.addEventListener('blur', () => this.keys.clear(), { signal });
    window.addEventListener(
      'keyup',
      (e) => {
        this.keys.delete(e.code);
        this.fast = e.shiftKey;
      },
      { signal },
    );
  }

  /** Removes the listeners, and what was set on the element. */
  dispose() {
    this.listeners.abort();
    this.pointers.clear();
    this.keys.clear();
    this.element.removeAttribute('tabindex');
    this.element.style.touchAction = '';
  }

  /** For drei's `Bounds`, which calls it after moving the camera: nothing to follow. */
  update() {}

  /** Moves with the keys held, before an image. Returns whether another one is needed. */
  step(now: number): boolean {
    const seconds = MathUtils.clamp((now - this.lastStep) / 1000, 0, 0.1);
    this.lastStep = now;
    if (!this.keys.size) return false;
    const length = this.size() * KEYS_PER_SECOND * seconds * (this.fast ? FASTER : 1);
    const move = new Vector3();
    for (const code of this.keys) move.add(new Vector3(...(KEYS[code] ?? [0, 0, 0])));
    if (length && move.lengthSq()) this.slide(...move.multiplyScalar(length).toArray());
    return true;
  }

  /** Moves the camera by `change`, and says so before and after. */
  private apply(change: () => void) {
    this.dispatchEvent({ type: 'start' });
    change();
    this.camera.updateMatrixWorld();
    this.dispatchEvent({ type: 'change' });
  }

  /** Turns by angles in radians: to the left, and up. */
  private look(left: number, up: number) {
    this.apply(() => {
      const direction = this.camera.getWorldDirection(new Vector3());
      const pitch = Math.asin(MathUtils.clamp(direction.z, -1, 1));
      const heading = Math.atan2(direction.y, direction.x) + left;
      const next = MathUtils.clamp(pitch + up, -PITCH_MAX, PITCH_MAX);
      direction.set(
        Math.cos(next) * Math.cos(heading),
        Math.cos(next) * Math.sin(heading),
        Math.sin(next),
      );
      this.camera.lookAt(direction.add(this.camera.position));
    });
  }

  /** Moves in the axes of the view, in scene units. */
  private slide(right: number, up: number, forward: number) {
    this.apply(() => {
      const step = new Vector3(right, up, -forward);
      this.camera.position.add(step.applyQuaternion(this.camera.quaternion));
    });
  }

  /** Moves by `length` towards a point of the view (negative: away from it). */
  private towards([x, y]: [number, number], length: number) {
    this.apply(() => {
      const ray = new Vector3(x, y, 0.5).unproject(this.camera).sub(this.camera.position);
      this.camera.position.addScaledVector(ray.normalize(), length);
    });
  }

  /** A position in the page, in normalized device coordinates. */
  private ndc(clientX: number, clientY: number): [number, number] {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    return [((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2];
  }

  private down(event: PointerEvent) {
    this.element.focus({ preventScroll: true });
    this.element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      slide: event.button === 2 || event.button === 1,
    });
  }

  private move(event: PointerEvent) {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
    if (!dx && !dy) return;
    const before = [...this.pointers.values()].slice(0, 2).map(({ x, y }) => ({ x, y }));
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const after = [...this.pointers.values()].slice(0, 2);
    const height = this.element.clientHeight;
    const [a0, b0] = before;
    const [a1, b1] = after;
    if (!a0 || !a1) return;
    if (!b0 || !b1) {
      if (!pointer.slide) {
        const angle = MathUtils.degToRad(this.camera.fov) / height; // per pixel
        this.look(dx * angle, dy * angle);
        return;
      }
      this.slideBy(a0, a1);
      return;
    }
    // Two fingers: their middle slides the view, their spread moves it.
    const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const spread = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const to = middle(a1, b1);
    this.slideBy(middle(a0, b0), to);
    this.towards(this.ndc(to.x, to.y), (spread(a1, b1) - spread(a0, b0)) * PINCH * this.size());
  }

  /** Slides the view as the pointer goes from a point of the page to another. */
  private slideBy(from: Point, to: Point) {
    const unit = SLIDE * this.size();
    this.slide(-(to.x - from.x) * unit, (to.y - from.y) * unit, 0);
  }

  private wheel(event: WheelEvent) {
    event.preventDefault();
    if (!event.deltaY) return;
    // A trackpad pinch comes as a wheel with Ctrl, in small steps.
    const notches = (event.deltaY / (NOTCH[event.deltaMode] ?? 100)) * (event.ctrlKey ? 5 : 1);
    const length = MathUtils.clamp(notches, -3, 3) * WHEEL_PER_NOTCH * this.size();
    this.towards(this.ndc(event.clientX, event.clientY), -length);
  }

  private key(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      // A shortcut; on a Mac, the keys released with Cmd down are not told.
      this.keys.clear();
      return;
    }
    this.fast = event.shiftKey;
    if (!KEYS[event.code]) return;
    event.preventDefault(); // the arrows would scroll
    if (this.keys.has(event.code)) return;
    if (!this.keys.size) this.lastStep = performance.now();
    this.keys.add(event.code);
    this.dispatchEvent({ type: 'change' });
  }
}
