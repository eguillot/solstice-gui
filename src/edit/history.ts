import { applyPatches, invertPatches, type Patch } from './patch';

/**
 * One undoable step: the patches it applied (in order) and those undoing it.
 * Every edit, from a form, a command or the text editor, is one step of the
 * same history (ADR 0007).
 */
export interface Step {
  /** What the user did, for the Undo/Redo tooltips (e.g. "Edit radius", "Typing"). */
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inverse: readonly Patch[];
  /**
   * Consecutive steps with the same key, close in time, merge into one
   * (typing a word is one undo step).
   */
  readonly mergeKey?: string | undefined;
  /** `Date.now()` of the last patch merged in. */
  readonly time: number;
}

export interface History {
  readonly undo: readonly Step[];
  readonly redo: readonly Step[];
}

/** Result of an edit, undo or redo: the new text and history, and the patches applied to get there. */
export interface Applied {
  text: string;
  history: History;
  applied: readonly Patch[];
}

export const EMPTY_HISTORY: History = { undo: [], redo: [] };

/** Steps with the same merge key at most this far apart merge. */
export const MERGE_WINDOW_MS = 1000;
/** Oldest steps are dropped beyond this. */
export const MAX_STEPS = 500;

export interface EditOptions {
  label: string;
  mergeKey?: string | undefined;
  /** Clock, for tests. */
  now?: number;
}

/**
 * Record `patches` applied to `before`: a new step, or merged into the last
 * one. Any redo is dropped. Returns the new text and history.
 */
export function record(
  history: History,
  before: string,
  patches: readonly Patch[],
  { label, mergeKey, now = Date.now() }: EditOptions,
): Applied {
  const text = applyPatches(before, patches);
  if (patches.length === 0 || text === before) return { text: before, history, applied: [] };
  const inverse = invertPatches(before, patches);
  const last = history.undo.at(-1);
  if (
    last &&
    mergeKey !== undefined &&
    last.mergeKey === mergeKey &&
    now - last.time <= MERGE_WINDOW_MS
  ) {
    const undone = [...inverse, ...last.inverse];
    if (applyPatches(text, undone) === text) {
      // Typed back to where the step started: nothing left to undo.
      return { text, history: { undo: history.undo.slice(0, -1), redo: [] }, applied: patches };
    }
    const merged: Step = {
      label: last.label,
      mergeKey,
      patches: [...last.patches, ...patches],
      inverse: undone,
      time: now,
    };
    return {
      text,
      history: { undo: [...history.undo.slice(0, -1), merged], redo: [] },
      applied: patches,
    };
  }
  const step: Step = { label, mergeKey, patches, inverse, time: now };
  return {
    text,
    history: { undo: [...history.undo, step].slice(-MAX_STEPS), redo: [] },
    applied: patches,
  };
}

/** Undo the last step: the text before it and the history after. `null` if none. */
export function undo(history: History, text: string): Applied | null {
  const step = history.undo.at(-1);
  if (!step) return null;
  const rest = history.undo.slice(0, -1);
  const top = rest.at(-1);
  return {
    text: applyPatches(text, step.inverse),
    // The step uncovered by an undo never absorbs the next edit either:
    // typing after an undo starts a new step.
    history: {
      undo: top ? [...rest.slice(0, -1), { ...top, mergeKey: undefined }] : rest,
      redo: [...history.redo, step],
    },
    applied: step.inverse,
  };
}

/** Redo the last undone step. `null` if none. */
export function redo(history: History, text: string): Applied | null {
  const step = history.redo.at(-1);
  if (!step) return null;
  return {
    applied: step.patches,
    text: applyPatches(text, step.patches),
    // A redone step never absorbs the next edit.
    history: {
      undo: [...history.undo, { ...step, mergeKey: undefined }],
      redo: history.redo.slice(0, -1),
    },
  };
}
