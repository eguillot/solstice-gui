import { describe, expect, it } from 'vitest';
import { effectiveFocus, layoutSize } from '../src/ui/layout';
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

describe('diagnostics summary', () => {
  it('counts by severity', () => {
    const d = (severity: 'error' | 'warning' | 'info') => ({ severity, message: '' });
    expect(summary([d('error'), d('warning'), d('warning'), d('info')])).toBe(
      '1 error, 2 warnings, 1 info',
    );
    expect(summary([d('info'), d('info')])).toBe('2 info');
  });
});
