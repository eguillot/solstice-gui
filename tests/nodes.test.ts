import { describe, expect, it } from 'vitest';
import { sourceSnippet } from '../src/yaml/nodes';

describe('sourceSnippet', () => {
  const text = '- entity:\n    name: a\n    children:\n    - name: b\n      primary: 0\n';

  it('restores the first-line indentation and dedents', () => {
    const start = text.indexOf('name: b');
    const end = text.indexOf('0\n', start) + 1;
    expect(sourceSnippet(text, [start, end])).toBe('name: b\nprimary: 0');
  });

  it('handles CRLF and a range at offset 0', () => {
    expect(sourceSnippet('a: 1\r\nb: 2\r\n', [0, 10])).toBe('a: 1\nb: 2');
  });
});
