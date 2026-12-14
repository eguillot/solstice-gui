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
): { text: string; history: History } {
  const text = applyPatches(before, patches);
  if (patches.length === 0 || text === before) return { text: before, history };
  const inverse = invertPatches(before, patches);
  const last = history.undo.at(-1);
  if (
    last &&
    mergeKey !== undefined &&
    last.mergeKey === mergeKey &&
    now - last.time <= MERGE_WINDOW_MS
  ) {
    const merged: Step = {
      label: last.label,
      mergeKey,
      patches: [...last.patches, ...patches],
      inverse: [...inverse, ...last.inverse],
      time: now,
    };
    return { text, history: { undo: [...history.undo.slice(0, -1), merged], redo: [] } };
  }
  const step: Step = { label, mergeKey, patches, inverse, time: now };
  return { text, history: { undo: [...history.undo, step].slice(-MAX_STEPS), redo: [] } };
}

/** Undo the last step: the text before it and the history after. `null` if none. */
export function undo(history: History, text: string): { text: string; history: History } | null {
  const step = history.undo.at(-1);
  if (!step) return null;
  return {
    text: applyPatches(text, step.inverse),
    history: { undo: history.undo.slice(0, -1), redo: [...history.redo, step] },
  };
}

/** Redo the last undone step. `null` if none. */
export function redo(history: History, text: string): { text: string; history: History } | null {
  const step = history.redo.at(-1);
  if (!step) return null;
  return {
    text: applyPatches(text, step.patches),
    // A redone step never absorbs the next edit.
    history: {
      undo: [...history.undo, { ...step, mergeKey: undefined }],
      redo: history.redo.slice(0, -1),
    },
  };
}
