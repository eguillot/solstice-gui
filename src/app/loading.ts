import type { AppStore } from './store';

/** At most this long for an image: a page in the background draws none. */
const IMAGE_MS = 500;

/** Waits until the browser has shown the current state of the page; nothing to wait for in tests. */
async function painted(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function' || document.hidden) return;
  await new Promise<void>((resolve) => {
    const late = setTimeout(resolve, IMAGE_MS);
    requestAnimationFrame(() => {
      clearTimeout(late);
      setTimeout(resolve); // after the image itself
    });
  });
}

/** Counts `n` more things (or fewer) being loaded: the wheel shows above 0. */
export const addLoading = (store: AppStore, n: number) =>
  store.setState((s) => ({ loading: s.loading + n }));

/** The start of the last load of each editor. */
const starts = new WeakMap<AppStore, Promise<unknown>>();

/**
 * Runs `work`, which opens or reads files, with the waiting wheel ready
 * (`ui/LoadingWheel.tsx`). Reading a large scene blocks the page: the wheel has
 * to be on the page before, and CSS alone shows it when its time comes. It is
 * removed once the 3D view has drawn the scene. Loads start in the order asked:
 * the last one asked for is the one shown.
 */
export async function whileLoading<T>(store: AppStore, work: () => Promise<T>): Promise<T> {
  addLoading(store, 1);
  try {
    const start = Promise.all([starts.get(store), painted()]);
    starts.set(store, start);
    await start;
    return await work();
  } finally {
    // The view draws in the image that follows the change, or in the next one.
    void painted()
      .then(painted)
      .then(() => addLoading(store, -1));
  }
}
