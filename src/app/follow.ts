/**
 * When the scene (tree, 3D view, diagnostics) follows a value being typed:
 * at once, after a pause, or `auto`: after a pause when this computer is too
 * slow for the open scene (ADR 0007).
 */
export type FollowTyping = 'auto' | 'always' | 'pause';

export const isFollowTyping = (value: unknown): value is FollowTyping =>
  value === 'auto' || value === 'always' || value === 'pause';
