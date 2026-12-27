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
import { distanceAt, pointInSight } from '../src/scene/sight';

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

/** Controls on a view of 100 × 100 px, at the origin, looking along +Y, in a scene of 300 m. */
function setup(size = 300) {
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
  const controls = new FlyControls(camera, element as unknown as HTMLElement, () => size);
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

  it('goes towards the pointer with the wheel, by 1/100 of the scene per notch', () => {
    const { camera, send, heading } = setup();
    const wheel = send('wheel', { deltaY: -100, clientX: 50, clientY: 50 });
    expect(wheel.defaultPrevented).toBe(true);
    near(camera.position, [0, 3, 0]);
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
    expect(camera.position.y).toBeCloseTo(3, 1); // 20 px at 1/2000 of the scene
    const { y } = camera.position;
    pointer('pointermove', 1, 30, 60);
    pointer('pointermove', 2, 70, 60); // down: the view goes up
    expect(camera.position.z).toBeCloseTo(0.6, 1); // 10 px at 1/5000 of the scene
    expect(Math.abs(camera.position.y - y)).toBeLessThan(0.5);
  });

  it('slides with the right button, against the pointer', () => {
    const { camera, pointer } = setup();
    pointer('pointerdown', 1, 50, 50, 2);
    pointer('pointermove', 1, 60, 50); // 10 px at 1/5000 of the scene
    near(camera.position, [-0.6, 0, 0]);
  });

  it('moves while keys are held, faster with Shift, and stops for a shortcut', () => {
    const { camera, send, image } = setup();
    vi.advanceTimersByTime(5000); // a long time without an image is not a jump
    send('keydown', { code: 'KeyW' });
    image(100);
    near(camera.position, [0, 1, 0]);
    send('keydown', { code: 'KeyE' });
    send('keydown', { code: 'ShiftLeft', shiftKey: true });
    image(100);
    near(camera.position, [0, 6, 5]);
    expect(send('keydown', { code: 'KeyS', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(image(100)).toBe(false);
    near(camera.position, [0, 6, 5]);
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

  it('moves by the same length wherever the camera is', () => {
    const { camera, send, image } = setup();
    for (const place of [new Vector3(0, 9.99, 0), new Vector3(5000, -8000, 700)]) {
      const from = (move: () => void) => {
        camera.position.copy(place);
        camera.updateMatrixWorld();
        move();
        return camera.position.distanceTo(place);
      };
      const held = from(() => {
        send('keydown', { code: 'KeyW' });
        for (let i = 0; i < 10; i++) image(50);
        send('keyup', { code: 'KeyW' }, page);
      });
      expect(held).toBeCloseTo(5, 6); // 1/30 of 300 m per second, half a second
      const notch = from(() => send('wheel', { deltaY: -100, clientX: 50, clientY: 50 }));
      expect(notch).toBeCloseTo(3, 6);
    }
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
  it('is at a third of the size of the scene when there is nothing', () => {
    place(0, -20, 0);
    const box = new Box3(new Vector3(-10, -21, 0), new Vector3(-10, -21, 15));
    near(pointInSight(camera, content, box), [0, 5, 0]);
  });
});
