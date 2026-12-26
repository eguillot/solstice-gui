// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppStore } from '../src/app/store';
import { StoreProvider } from '../src/app/StoreProvider';
import { SunControl } from '../src/ui/SunControl';

afterEach(cleanup);

function setup() {
  const store = createAppStore();
  render(
    <StoreProvider store={store}>
      <SunControl />
    </StoreProvider>,
  );
  return store;
}

// spec: solstice-format.md#sun — the direction is `solstice -D azimuth,elevation`.
describe('sun direction control', () => {
  it('sets the direction once both angles are valid, and shows the option', () => {
    const store = setup();
    expect(store.getState().sun).toBeNull();
    expect(screen.getByText('-D azimuth,elevation')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '45' } });
    expect(store.getState().sun).toBeNull();
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '70' } });
    expect(store.getState().sun).toEqual({ azimuth: 45, elevation: 70 });
    expect(screen.getByText('solstice -D45,70')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('azimuth slider'), { target: { value: '90' } });
    expect(store.getState().sun).toEqual({ azimuth: 90, elevation: 70 });
  });

  it('refuses angles out of the bounds of solstice -D, keeping the last valid direction', () => {
    const store = setup();
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '360' } });
    expect(screen.getByRole('alert').textContent).toMatch(/azimuth must be in \[0, 360\[/);
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '91' } });
    expect(screen.getByRole('alert').textContent).toMatch(/elevation must be in \[0, 90\]/);
    expect(store.getState().sun).toEqual({ azimuth: 10, elevation: 20 });
  });

  it('clears the direction when both angles are emptied', () => {
    const store = setup();
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '' } });
    expect(store.getState().sun).toBeNull();
  });

  it('asks for both angles when one is emptied, and stops showing the option', () => {
    const store = setup();
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '' } });
    expect(screen.getByRole('alert').textContent).toBe('both angles are needed');
    expect(screen.queryByText('solstice -D10,20')).toBeNull();
    expect(store.getState().sun).toEqual({ azimuth: 10, elevation: 20 });
  });

  it('orients the pivots of the open scene for the direction', async () => {
    const store = setup();
    const text =
      '- sun: {dni: 1}\n- entity: {name: h, zx_pivot: {target: {direction: [0, 0, 1]}}}\n';
    await store.getState().openFiles([{ path: 's.yaml', blob: new Blob([text]) }]);
    expect(store.getState().file?.pivots.poses.size).toBe(0);
    store.getState().setSun({ azimuth: 0, elevation: 30 });
    expect(store.getState().file?.pivots.poses.get('1/entity')).toBeDefined();
  });

  it('keeps the direction when another scene is opened', async () => {
    const store = setup();
    store.getState().setSun({ azimuth: 180, elevation: 45 });
    await store.getState().openFiles([{ path: 's.yaml', blob: new Blob(['- sun: {dni: 1}\n']) }]);
    expect(store.getState().sun).toEqual({ azimuth: 180, elevation: 45 });
  });

  it('turns the pivots on Enter, without waiting for a pause', async () => {
    const store = setup();
    const text =
      '- sun: {dni: 1}\n- entity: {name: h, zx_pivot: {target: {direction: [0, 0, 1]}}}\n';
    await store.getState().openFiles([{ path: 's.yaml', blob: new Blob([text]) }]);
    store.getState().setFollowTyping('pause');
    const turned = () => store.getState().file?.pivots.poses.size;
    fireEvent.change(screen.getByLabelText('azimuth'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('elevation'), { target: { value: '30' } });
    expect(turned()).toBe(0);
    fireEvent.keyDown(screen.getByLabelText('elevation'), { key: 'Enter' });
    expect(turned()).toBe(1);
  });
});
