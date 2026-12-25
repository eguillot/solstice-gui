import { useSyncExternalStore } from 'react';
import { useAppStore } from './storeContext';

/** Colours shown: night (`dark`) or day (`light`), for the panes and the 3D view. */
export type Theme = 'dark' | 'light';
/** What is asked for: one of them, or the one the system is set to. */
export type ThemeChoice = Theme | 'system';

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  value === 'dark' || value === 'light' || value === 'system';

const LIGHT = '(prefers-color-scheme: light)';
// Absent from jsdom; every supported browser has it.
const systemQuery = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(LIGHT) : undefined;

function onSystemChange(changed: () => void): () => void {
  const query = systemQuery();
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}

/** The theme to show, following the system as it changes when it is the choice. */
export function useTheme(): Theme {
  const choice = useAppStore((s) => s.theme);
  const system = useSyncExternalStore(onSystemChange, (): Theme =>
    systemQuery()?.matches ? 'light' : 'dark',
  );
  return choice === 'system' ? system : choice;
}
