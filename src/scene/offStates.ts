import { holderIn } from '../model/holder';
import type { Off } from './batches';

interface Heliostat {
  id: string;
  state: { state: Off } | null;
}

/** The state of the heliostat that holds an object, by the object's id, when that one is off. */
export function offStates(heliostats: readonly Heliostat[]): (id: string) => Off | undefined {
  const off = new Map(heliostats.flatMap((h) => (h.state ? [[h.id, h.state.state]] : [])));
  return (id) => {
    const holder = holderIn(off, id);
    return holder === undefined ? undefined : off.get(holder);
  };
}
