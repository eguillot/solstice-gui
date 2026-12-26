/**
 * Public API of the library (ADR 0006, docs/EMBEDDING.md): `mount` and its
 * types. The bundle's entry is `lib.ts`, which adds the stylesheet; this file
 * stays free of it so its `.d.ts` has no CSS import.
 */

export { mount } from './app/mount';
export type {
  Assets,
  Bytes,
  ChangeEvent,
  EditorHandle,
  HostDiagnostic,
  MountOptions,
  SelectEvent,
  YamlFile,
} from './app/mount';
export { ALL_BUTTONS, DEFAULT_OPTIONS } from './app/options';
export type { EditorOptions, EditorOptionsInput, Example, ToolbarButtons } from './app/options';
export type { FollowTyping } from './app/follow';
export type { Theme, ThemeChoice } from './app/theme';
export type { Patch } from './edit/patch';
export type { InputFile } from './app/store';
export type { SunAngles } from './geometry/sun';
export type { OutlineKind } from './model/outline';
export type { Diagnostic, Severity } from './yaml/types';
