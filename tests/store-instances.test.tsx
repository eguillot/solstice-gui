// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { useAppStore } from '../src/app/storeContext';

// ADR 0006 — one store per editor instance, nothing at module level.

function Probe({ label }: { label: string }) {
  const name = useAppStore((s) => s.file?.name ?? 'none');
  const selection = useAppStore((s) => s.selection ?? 'none');
  return <p data-testid={label}>{`${name}|${selection}`}</p>;
}

const yaml = (path: string) => ({ path, blob: new Blob(['- sun: {dni: 1}\n']) });

afterEach(cleanup);

describe('store per instance', () => {
  it('keeps two editors on one page independent', async () => {
    const a = createAppStore();
    const b = createAppStore();
    render(
      <>
        <StoreProvider store={a}>
          <Probe label="a" />
        </StoreProvider>
        <StoreProvider store={b}>
          <Probe label="b" />
        </StoreProvider>
      </>,
    );
    await act(() => a.getState().openFiles([yaml('a.yaml')]));
    act(() => b.getState().select('x'));
    expect(screen.getByTestId('a').textContent).toBe('a.yaml|none');
    expect(screen.getByTestId('b').textContent).toBe('none|x');
  });

  it('gives each provider without a store a fresh one', () => {
    const { unmount } = render(
      <StoreProvider>
        <Probe label="first" />
      </StoreProvider>,
    );
    unmount();
    render(
      <StoreProvider>
        <Probe label="second" />
      </StoreProvider>,
    );
    expect(screen.getByTestId('second').textContent).toBe('none|none');
  });

  it('refuses a component outside a provider', () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Probe label="orphan" />)).toThrow(/outside <StoreProvider>/);
    } finally {
      console.error = quiet;
    }
  });
});
