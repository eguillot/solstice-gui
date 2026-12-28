import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three';
import { FlyControls } from '../src/scene/flyControls';
import { deflection } from '../src/ui/deflection';
import { distanceAround, distanceAt, pointInSight } from '../src/scene/sight';

let page: EventTarget;
beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('window', page);
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function cameraAtOrigin() {
  const camera = new PerspectiveCamera(90, 1, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  return camera;
}

/** Controls on a view of 100 × 100 px, at the origin, looking along +Y. */
function setup(distance = 10) {
  const camera = cameraAtOrigin();
  const element = Object.assign(new EventTarget(), {
    clientHeight: 100,
    tabIndex: -1,
    style: { touchAction: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    focus() {},
    setPointerCapture() {},
    removeAttribute() {},
  });
  const controls = new FlyControls(camera, element as unknown as HTMLElement, () => distance);
  const seen = { start: 0, change: 0 };
  controls.addEventListener('start', () => seen.start++);
  controls.addEventListener('change', () => seen.change++);
  const send = (type: string, props: object, target: EventTarget = element) => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event;
  };
  const pointer = (type: string, pointerId: number, x: number, y: number, button = 0) =>
    send(type, { pointerId, clientX: x, clientY: y, button });
  const heading = () => camera.getWorldDirection(new Vector3());
  /** An image, `ms` after the last one. */
  const image = (ms: number) => {
    vi.advanceTimersByTime(ms);
    return controls.step(performance.now());
  };
  return { camera, element, controls, seen, send, pointer, heading, image };
}

const near = (vector: Vector3, expected: number[]) =>
  vector.toArray().forEach((v, i) => expect(v).toBeCloseTo(expected[i] ?? NaN, 6));

describe('FlyControls', () => {
  it('looks around on a drag, without moving, the horizon level', () => {
    const { camera, pointer, heading } = setup();
    pointer('pointerdown', 1, 50, 50);
    pointer('pointermove', 1, 100, 50); // half of 90°, the scene goes right
    near(heading(), [-Math.SQRT1_2, Math.SQRT1_2, 0]);
    pointer('pointermove', 1, 100, 1000); // up, never past the zenith
    expect(heading().z).toBeGreaterThan(0.99);
    expect(heading().z).toBeLessThan(1);
    expect(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).z).toBeCloseTo(0, 6);
    near(camera.position, [0, 0, 0]);
    pointer('pointerup', 1, 100, 1000);
    const before = heading().toArray();
    pointer('pointermove', 1, 0, 0);
    near(heading(), before);
  });

  it('goes towards the pointer with the wheel, by a share of the distance', () => {
    const { camera, send, heading } = setup();
    const wheel = send('wheel', { deltaY: -100, clientX: 50, clientY: 50 });
    expect(wheel.defaultPrevented).toBe(true);
    near(camera.position, [0, 10 * (1 - 0.95 ** 2), 0]);
    near(heading(), [0, 1, 0]);
    camera.position.set(0, 0, 0);
    camera.updateMatrixWorld();
    send('wheel', { deltaY: 100, clientX: 100, clientY: 50 }); // back, from the right edge (45°)
    expect(camera.position.x).toBeLessThan(0);
    expect(camera.position.x).toBeCloseTo(camera.position.y, 6);
  });

  it('slides and moves with two fingers', () => {
    const { camera, pointer } = setup();
    pointer('pointerdown', 1, 40, 50);
    pointer('pointerdown', 2, 60, 50);
    pointer('pointermove', 1, 30, 50);
    pointer('pointermove', 2, 70, 50); // spread twice as wide, same middle
    expect(Math.abs(camera.position.x)).toBeLessThan(0.5);
    expect(camera.position.y).toBeGreaterThan(4);
    const { y } = camera.position;
    pointer('pointermove', 1, 30, 60);
    pointer('pointermove', 2, 70, 60); // down: the view goes up
    expect(camera.position.z).toBeGreaterThan(1.5);
    expect(Math.abs(camera.position.y - y)).toBeLessThan(0.5);
  });

  it('slides the point under the right button with the pointer', () => {
    const { camera, pointer } = setup();
    pointer('pointerdown', 1, 50, 50, 2);
    pointer('pointermove', 1, 60, 50); // 10 px of 100, 20 m seen at 10 m
    near(camera.position, [-2, 0, 0]);
  });

  it('moves while keys are held, faster with Shift, and stops for a shortcut', () => {
    const { camera, send, image } = setup();
    vi.advanceTimersByTime(5000); // a long time without an image is not a jump
    send('keydown', { code: 'KeyW' });
    image(100);
    near(camera.position, [0, 0.8, 0]);
    send('keydown', { code: 'KeyE' });
    send('keydown', { code: 'ShiftLeft', shiftKey: true });
    image(100);
    near(camera.position, [0, 3.8, 3]);
    expect(send('keydown', { code: 'KeyS', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(image(100)).toBe(false);
    near(camera.position, [0, 3.8, 3]);
  });

  it('moves in proportion of the push of the joystick', () => {
    const { camera, controls, image } = setup();
    vi.advanceTimersByTime(5000);
    controls.push([0, 0, 0.5]);
    expect(image(100)).toBe(true);
    near(camera.position, [0, 0.4, 0]);
    controls.push([0, 0, 0]);
    expect(image(100)).toBe(false);
    near(camera.position, [0, 0.4, 0]);
  });

  it('asks for images only while something moves', () => {
    const { controls, seen, send, pointer, image } = setup();
    expect(image(100)).toBe(false);
    pointer('pointerdown', 1, 50, 50); // a click does not move the view
    pointer('pointerup', 1, 50, 50);
    expect(seen).toEqual({ start: 0, change: 0 });
    send('keydown', { code: 'ArrowUp' });
    expect(seen).toEqual({ start: 0, change: 1 }); // the image that moves
    expect(image(16)).toBe(true);
    expect(seen).toEqual({ start: 1, change: 2 });
    send('keyup', { code: 'ArrowUp' }, page);
    expect(controls.step(performance.now())).toBe(false);
  });

  it('forgets the keys held when the view loses the focus', () => {
    const { send, image } = setup();
    send('keydown', { code: 'KeyW' });
    send('blur', {});
    expect(image(16)).toBe(false);
  });

  it('goes through an obstacle, however close', () => {
    const { camera, send } = setup(0.001);
    send('wheel', { deltaY: -100, clientX: 50, clientY: 50 });
    expect(camera.position.y).toBeGreaterThan(0.04); // a share of 1/200 of the scene
  });

  it('leaves the page alone once disposed', () => {
    const { camera, controls, element, send, image } = setup();
    expect(element.style.touchAction).toBe('none');
    send('keydown', { code: 'KeyW' });
    controls.dispose();
    expect(element.style.touchAction).toBe('');
    const wheel = send('wheel', { deltaY: -100, clientX: 50, clientY: 50 });
    expect(wheel.defaultPrevented).toBe(false);
    expect(image(100)).toBe(false);
    near(camera.position, [0, 0, 0]);
  });
});

describe('deflection', () => {
  it('pushes in the direction of the finger, 1 at most, finer near the middle', () => {
    expect(deflection(3, -3, 50)).toEqual([0, 0]); // dead zone
    const [right, forward] = deflection(0, -50, 50);
    expect(right).toBeCloseTo(0);
    expect(forward).toBeCloseTo(1);
    const [r, f] = deflection(300, 300, 50); // beyond the edge
    expect(Math.hypot(r, f)).toBeCloseTo(1);
    expect(r).toBeGreaterThan(0);
    expect(f).toBeLessThan(0);
    expect(deflection(25, 0, 50)[0]).toBeLessThan(0.5);
  });
});

describe('what is in sight', () => {
  const camera = cameraAtOrigin();
  const content = new Group();
  const cube = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
  content.add(cube);
  const place = (x: number, y: number, z: number) => {
    cube.position.set(x, y, z);
    content.updateMatrixWorld(true);
    return new Box3().setFromObject(content);
  };

  it('is the object at the point of the view', () => {
    const box = place(0, 11, 0);
    expect(distanceAt(camera, content, 0, 0)).toBeCloseTo(10);
    expect(distanceAt(camera, content, 0.9, 0)).toBeNull();
    // Looking at the centre of the scene: around it, not the surface before it.
    near(pointInSight(camera, content, box), [0, 11, 0]);
    near(
      pointInSight(camera, content, box.clone().expandByVector(new Vector3(9, 0, 0))),
      [0, 11, 0],
    );
    box.max.x = 30;
    near(pointInSight(camera, content, box), [0, 10, 0]);
  });
  it('is the nearest object around, else the centre of the scene', () => {
    expect(distanceAround(camera, content, place(5.5, 11, 5.5))).toBeGreaterThan(10);
    expect(distanceAround(camera, content, place(0, -20, 0))).toBeCloseTo(20); // behind
    expect(distanceAround(camera, new Group(), new Box3())).toBeNull();
    place(0, -20, 0);
    const box = new Box3(new Vector3(-10, -21, 0), new Vector3(-10, -21, 15));
    near(pointInSight(camera, content, box), [0, 5, 0]); // a third of its size
  });
});
