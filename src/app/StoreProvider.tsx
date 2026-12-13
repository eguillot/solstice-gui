import { useState, type ReactNode } from 'react';
import { createAppStore, type AppStore } from './store';
import { StoreContext } from './storeContext';

/**
 * Gives the editor below it its own store (ADR 0006). A host may pass one to
 * drive the editor from outside; otherwise a new store is created on mount
 * and dropped on unmount.
 */
export function StoreProvider({ store, children }: { store?: AppStore; children: ReactNode }) {
  const [own] = useState(() => store ?? createAppStore());
  return <StoreContext.Provider value={store ?? own}>{children}</StoreContext.Provider>;
}
