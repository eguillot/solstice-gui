import { useEffect } from 'react';
import { addLoading } from '../app/loading';
import { useAppStore, useAppStoreApi } from '../app/storeContext';

/**
 * A waiting wheel over the editor while something loads, seen after 1 second
 * only. That delay and the turning are CSS animations of `opacity` and
 * `transform`: browsers keep them going while a large scene blocks the page.
 */
export function LoadingWheel() {
  const loading = useAppStore((s) => s.loading > 0);
  return (
    <div className="sg-loading" role="status">
      {loading && (
        <div className="sg-loading__box">
          <span className="sg-loading__wheel" aria-hidden />
          Loading…
        </div>
      )}
    </div>
  );
}

/** In place of a pane whose code is on its way: the wheel, and no text of its own. */
export function PaneLoading() {
  const store = useAppStoreApi();
  useEffect(() => {
    addLoading(store, 1);
    return () => addLoading(store, -1);
  }, [store]);
  return null;
}
