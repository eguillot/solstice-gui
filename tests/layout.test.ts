import { describe, expect, it } from 'vitest';
import {
  canSwitchFocus,
  controlsInBar,
  effectiveFocus,
  gridTemplate,
  layoutSize,
} from '../src/ui/layout';
import { summary } from '../src/ui/diagnostics';

describe('layout by container size (docs/ROADMAP.md, phones and tablets)', () => {
  it('is compact on a phone in portrait or landscape, medium on a tablet, wide on a desktop', () => {
    expect(layoutSize(402, 874)).toBe('compact'); // iPhone 16 Pro portrait
    expect(layoutSize(874, 402)).toBe('compact'); // landscape: too short for side by side
    expect(layoutSize(810, 1080)).toBe('medium'); // iPad portrait
    expect(layoutSize(1400, 850)).toBe('wide');
  });
  it('shows the 3D view for "both" when panes cannot sit side by side', () => {
    expect(effectiveFocus('both', 'compact')).toBe('3d');
    expect(effectiveFocus('text', 'compact')).toBe('text');
    expect(effectiveFocus('both', 'medium')).toBe('both');
  });
});

describe('panes option (docs/EMBEDDING.md)', () => {
  const F = 'minmax(0, 1fr)';
  it('lays out every pane as the standalone app did', () => {
    expect(gridTemplate('wide', 'both')).toBe(
      `'toolbar toolbar toolbar' auto 'left view right' ${F} 'diag diag diag' auto / 300px ${F} 340px`,
    );
    expect(gridTemplate('medium', 'both')).toBe(
      `'toolbar toolbar' auto 'left view' ${F} 'right view' ${F} 'diag diag' auto / 280px ${F}`,
    );
    expect(gridTemplate('wide', 'text')).toBe(
      `'toolbar toolbar' auto 'left right' ${F} 'diag diag' auto / ${F} ${F}`,
    );
    expect(gridTemplate('compact', 'text')).toBe(
      `'toolbar' auto 'left' ${F} 'right' ${F} 'diag' auto / ${F}`,
    );
    expect(gridTemplate('compact', '3d')).toBe(`'toolbar' auto 'view' ${F} 'diag' auto / ${F}`);
  });
  it('gives the space of a hidden pane to the others', () => {
    const noTree = { left: false, view: true, right: true };
    expect(gridTemplate('wide', 'both', noTree)).toBe(
      `'toolbar toolbar' auto 'view right' ${F} 'diag diag' auto / ${F} 340px`,
    );
    expect(gridTemplate('medium', 'both', noTree)).toBe(
      `'toolbar toolbar' auto 'right view' ${F} 'diag diag' auto / 280px ${F}`,
    );
    expect(gridTemplate('compact', 'text', noTree)).toBe(
      `'toolbar' auto 'right' ${F} 'diag' auto / ${F}`,
    );
  });
  it('shows text only without a 3D view, the 3D view only without text panes', () => {
    const textOnly = { left: true, view: false, right: true };
    const viewOnly = { left: false, view: true, right: false };
    expect(effectiveFocus('both', 'wide', textOnly)).toBe('text');
    expect(effectiveFocus('3d', 'wide', textOnly)).toBe('text');
    expect(effectiveFocus('text', 'wide', viewOnly)).toBe('3d');
    expect(canSwitchFocus(textOnly)).toBe(false);
    expect(canSwitchFocus(viewOnly)).toBe(false);
    expect(canSwitchFocus({ left: true, view: true, right: false })).toBe(true);
  });
});

describe('controls of the 3D view', () => {
  it('go to the bar when the view is low and alone, as on a phone on its side', () => {
    expect(controlsInBar(402, '3d')).toBe(true);
    expect(controlsInBar(874, '3d')).toBe(false); // upright
    expect(controlsInBar(402, 'text')).toBe(false); // no view
  });
});

describe('diagnostics summary', () => {
  it('counts by severity', () => {
    const d = (severity: 'error' | 'warning' | 'info') => ({ severity, message: '' });
    expect(summary([d('error'), d('warning'), d('warning'), d('info')])).toBe(
      '1 error, 2 warnings, 1 info',
    );
    expect(summary([d('info'), d('info')])).toBe('2 info');
  });
});
