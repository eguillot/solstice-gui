// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OPTIONS, resolveOptions, SPEC_REF, specHref } from '../src/app/options';
import { OptionsProvider } from '../src/app/OptionsProvider';
import { createAppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { DiagnosticsBar } from '../src/ui/DiagnosticsBar';
import { confirmDiscard } from '../src/ui/unsaved';

// ADR 0006 rule 6 — no fixed URL, no global unless the host opts in.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('default spec URL', () => {
  it('links to main outside a build (pinned to the commit by vite build)', () => {
    expect(SPEC_REF).toBe('main');
    expect(DEFAULT_OPTIONS.specUrl).toBe(
      'https://github.com/eguillot/solstice-gui/blob/main/docs/solstice-format.md',
    );
  });
});

describe('resolveOptions', () => {
  it('fills the gaps with the defaults', () => {
    expect(resolveOptions()).toEqual(DEFAULT_OPTIONS);
    expect(resolveOptions({ specUrl: undefined, guardUnsaved: false })).toEqual({
      ...DEFAULT_OPTIONS,
      guardUnsaved: false,
    });
  });
  it('merges panes one by one, all on by default', () => {
    expect(DEFAULT_OPTIONS.panes).toEqual({
      tree: true,
      properties: true,
      view3d: true,
      yaml: true,
    });
    expect(resolveOptions({ panes: { yaml: false, tree: undefined } }).panes).toEqual({
      tree: true,
      properties: true,
      view3d: true,
      yaml: false,
    });
  });
  it('merges toolbar buttons one by one, all off by default', () => {
    expect(DEFAULT_OPTIONS.toolbar).toEqual({
      open: false,
      export: false,
      title: false,
      focus: false,
      theme: false,
    });
    expect(resolveOptions({ toolbar: { export: true, open: undefined } }).toolbar).toEqual({
      open: false,
      export: true,
      title: false,
      focus: false,
      theme: false,
    });
  });
});

describe('specHref', () => {
  it('appends the anchor, replacing a fragment of the base', () => {
    expect(specHref('https://x.test/spec.md', 'sun')).toBe('https://x.test/spec.md#sun');
    expect(specHref('https://x.test/spec.md#top', 'sun')).toBe('https://x.test/spec.md#sun');
  });
});

describe('spec links follow the specUrl option', () => {
  // A cuboid without size is reported with a link to the spec.
  const bad = {
    path: 'bad.yaml',
    blob: new Blob(['- entity: {name: box, primary: 0, geometry: [{cuboid: {}}]}\n']),
  };

  it('gives each editor on a page its own spec URL', async () => {
    const a = createAppStore();
    const b = createAppStore();
    render(
      <>
        <div data-testid="a">
          <OptionsProvider options={{ specUrl: 'https://a.test/spec.md' }}>
            <StoreProvider store={a}>
              <DiagnosticsBar />
            </StoreProvider>
          </OptionsProvider>
        </div>
        <div data-testid="b">
          <StoreProvider store={b}>
            <DiagnosticsBar />
          </StoreProvider>
        </div>
      </>,
    );
    await act(() => a.getState().openFiles([bad]));
    await act(() => b.getState().openFiles([bad]));
    const href = (id: string) =>
      screen.getByTestId(id).querySelector('a')?.getAttribute('href') ?? '';
    expect(href('a')).toMatch(/^https:\/\/a\.test\/spec\.md#/);
    expect(href('b').startsWith(`${DEFAULT_OPTIONS.specUrl}#`)).toBe(true);
  });
});

describe('guardUnsaved', () => {
  it('asks before discarding edits only when the guard is on', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const edited = new Set(['scene.yaml']);
    expect(confirmDiscard(edited)).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(confirmDiscard(edited, false)).toBe(true);
    expect(confirmDiscard(new Set())).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
