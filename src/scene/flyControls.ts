import { EventDispatcher, MathUtils, Vector3, type PerspectiveCamera } from 'three';

/**
 * Fly through the scene: the camera turns on itself and moves, where
 * OrbitControls keeps it around a point. Z up, the horizon level. Ported from
 * solstice-web's `flycontrols.js`, for the same gestures in both views:
 *
 *   drag, one finger          look around (the scene follows the pointer)
 *   wheel, pinch              forward and back, towards the pointer
 *   right drag, two fingers   slide sideways, up and down
 *   the joystick (`FlyPad`)   move, up / down, while a finger looks around
 *   W A S D or arrows, E / Q  move, up / down, with the focus; Shift: faster
 *
 * Speeds follow the distance to what is in sight: fast from afar, slow close to
 * an object, never so slow that one could not go through it. The owner preferred
 * it to a constant speed, after trying both (PR #118).
 */

const PITCH_MAX = MathUtils.degToRad(89);

/** Moves along the axes of the view, each in -1..1. */
export type Move = readonly [right: number, up: number, forward: number];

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
  /** Size of the scene (diagonal): bounds of the speeds. */
  size = 100;
  /** False: a drag or one finger does something else, and the camera stays. */
  looks = true;
  /** Not used to fly: drei's `Bounds` keeps the point it frames in the controls. */
  readonly target = new Vector3();

  private readonly pointers = new Map<number, Point & { slide: boolean }>();
  private readonly keys = new Set<string>();
  private fast = false;
  private pushed: Move = [0, 0, 0];
  private measured = { time: -Infinity, distance: 0, cost: 0 };
  private lastStep = 0;
  private readonly listeners = new AbortController();

  /**
   * `distanceAt(x, y)`: distance to what is drawn at a point of the view, in
   * normalized device coordinates, null for none.
   */
  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly element: HTMLElement,
    private readonly distanceAt: (x: number, y: number) => number | null,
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

  /** Moves held on the joystick, until the next call. */
  push(move: Move) {
    if (!this.held) this.lastStep = performance.now();
    this.pushed = move;
    this.dispatchEvent({ type: 'change' });
  }

  /** Whether a key or the joystick moves the camera. */
  private get held(): boolean {
    return this.keys.size > 0 || this.pushed.some(Boolean);
  }

  /** Moves with the keys and the joystick held, before an image. Returns whether another one is needed. */
  step(now: number): boolean {
    const seconds = MathUtils.clamp((now - this.lastStep) / 1000, 0, 0.1);
    this.lastStep = now;
    if (!this.held) return false;
    const length = this.distance() * seconds * (this.fast ? 3 : 0.8);
    const move = new Vector3(...this.pushed);
    for (const code of this.keys) move.add(new Vector3(...(KEYS[code] ?? [0, 0, 0])));
    if (length && move.lengthSq()) this.slide(...move.multiplyScalar(length).toArray());
    return true;
  }

  /** Distance that sets the speeds, at a point of the view. */
  private distance(x = 0, y = 0): number {
    // It looks at every object: measured a few times a second at most, and for
    // a tenth of the time at most (large scene, slow device).
    const now = performance.now();
    if (now - this.measured.time > Math.max(200, 10 * this.measured.cost)) {
      const seen = this.distanceAt(x, y) ?? this.size / 3;
      const distance = MathUtils.clamp(seen, this.size / 200, this.size);
      const time = performance.now();
      this.measured = { time, distance, cost: time - now };
    }
    return this.measured.distance;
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
    this.measured.time = -Infinity;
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
        if (!this.looks) return;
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
    const distance = this.slideBy(middle(a0, b0), to);
    this.towards(this.ndc(to.x, to.y), distance * (1 - spread(a0, b0) / spread(a1, b1)));
  }

  /** Slides what is under a point of the page to another; returns its distance. */
  private slideBy(from: Point, to: Point): number {
    const distance = this.distance(...this.ndc(to.x, to.y));
    const height = 2 * distance * Math.tan(MathUtils.degToRad(this.camera.fov) / 2);
    const unit = height / this.element.clientHeight;
    this.slide(-(to.x - from.x) * unit, (to.y - from.y) * unit, 0);
    return distance;
  }

  private wheel(event: WheelEvent) {
    event.preventDefault();
    if (!event.deltaY) return;
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
    // A trackpad pinch comes as a wheel with Ctrl, in small steps.
    const share = 1 - 0.95 ** (Math.min(300, Math.abs(pixels)) * (event.ctrlKey ? 0.1 : 0.02));
    const at = this.ndc(event.clientX, event.clientY);
    this.towards(at, -Math.sign(pixels) * share * this.distance(...at));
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
    if (!this.held) this.lastStep = performance.now();
    this.keys.add(event.code);
    this.dispatchEvent({ type: 'change' });
  }
}
