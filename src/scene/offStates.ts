import type { Off } from './batches';

interface Heliostat {
  id: string;
  state: { state: Off } | null;
}

/** The state of the heliostat that holds an object, by the object's id, when that one is off. */
export function offStates(heliostats: readonly Heliostat[]): (id: string) => Off | undefined {
  const off = new Map(heliostats.flatMap((h) => (h.state ? [[h.id, h.state.state]] : [])));
  return (id) => {
    if (off.size === 0) return undefined;
    for (let end = id.length; end > 0; end = id.lastIndexOf('/', end - 1)) {
      const state = off.get(id.slice(0, end));
      if (state) return state;
    }
    return undefined;
  };
}
