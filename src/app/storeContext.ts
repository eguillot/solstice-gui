import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { AppState, AppStore } from './store';

/** The editor instance's store, provided by `StoreProvider`. */
export const StoreContext = createContext<AppStore | null>(null);

/** The store of the enclosing editor; throws outside a `StoreProvider`. */
export function useAppStoreApi(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('solstice-gui: component used outside <StoreProvider>');
  return store;
}

/** Select a slice of the enclosing editor's state (re-renders when it changes). */
export function useAppStore<T>(selector: (state: AppState) => T): T {
  return useStore(useAppStoreApi(), selector);
}
