// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppStore } from '../src/app/store';
import { useAppStore } from '../src/app/storeContext';
import { StoreProvider } from '../src/app/StoreProvider';
import { PaneGuard } from '../src/ui/PaneGuard';

// Issue #125: a pane that fails leaves the rest of the editor alone.

function Pane() {
  const selection = useAppStore((s) => s.selection);
  if (selection === 'bad') throw new Error('cannot show this');
  return <p>shows {selection}</p>;
}

function setup(ofSelection: boolean) {
  const store = createAppStore();
  store.setState({ selection: 'good' });
  render(
    <StoreProvider store={store}>
      <PaneGuard name="properties pane" ofSelection={ofSelection}>
        <Pane />
      </PaneGuard>
    </StoreProvider>,
  );
  return (selection: string) => act(() => store.setState({ selection }));
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React reports what is caught
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PaneGuard', () => {
  it('says why a pane failed, until another node is selected', () => {
    const select = setup(true);
    select('bad');
    expect(screen.getByRole('alert').textContent).toMatch(/has failed.*cannot show this/);
    select('other');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('shows other')).toBeTruthy();
  });

  it('waits for "Try again" in a pane that does not follow the selection', () => {
    const select = setup(false);
    select('bad');
    select('other');
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('shows other')).toBeTruthy();
  });
});
