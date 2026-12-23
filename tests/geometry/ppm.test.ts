import { describe, expect, it } from 'vitest';
import { readPpm } from '../../src/geometry/ppm';

// spec: solstice-format.md#normal-map ([RSYS] src/image.c), D17
const bytes = (header: string, pixels: readonly number[] = []) =>
  new Uint8Array([...new TextEncoder().encode(header), ...pixels]).buffer;
const read = (header: string, pixels?: readonly number[]) => readPpm(bytes(header, pixels));

describe('readPpm', () => {
  it('reads text and binary images, in 8 and 16 bits, with comments', () => {
    const ok = { width: 2, height: 1, warnings: [] };
    expect(read('P3\n# made by hand\n2 1 # size\n255\n0 1 2\n253 254 255\n')).toEqual(ok);
    expect(read('P3 2 1 65535 0 1 2 65533 65534 65535')).toEqual(ok);
    expect(read('P6\n2 1\n255\n', [0, 1, 2, 10, 35, 255])).toEqual(ok);
  });

  it.each([
    ['another format', 'P5\n1 1\n255\n', /must start with P3 or P6/],
    ['an empty file', '', /must start with P3 or P6/],
    ['an empty image', 'P3\n0 1\n255\n', /empty/],
    ['a maximum value above 16 bits', 'P3\n1 1\n65536\n0 0 0', /\[1, 65535\]/],
    ['a null maximum value', 'P3\n1 1\n0\n0 0 0', /\[1, 65535\]/],
    ['a size that is no integer', 'P3\n1.5 1\n255\n', /width must be an integer, found "1.5"/],
    ['a header cut short', 'P3\n1 1\n', /maximum value is missing/],
    ['too few values', 'P3\n1 1\n255\n1 2\n', /value 3 of 3 is missing/],
    ['a value above 8 bits', 'P3\n1 1\n255\n1 2 256\n', /256 is above 255/],
    ['Windows line ends', 'P3\r\n1 1\r\n255\r\n1 2 3\r\n', /CRLF/],
    ['Windows line ends after the size only', 'P3\n1 1\r\n255\n1 2 3\n', /CRLF/],
  ])('refuses %s', (_, text, why) => {
    expect(() => read(text)).toThrow(why);
  });

  it('refuses a binary image with too few pixels', () => {
    expect(() => read('P6\n1 1\n255\n', [1, 2])).toThrow(
      '2 bytes of pixels where 1 × 1 pixels take 3',
    );
    // The pixels start after the line of the maximum value, not after the value.
    expect(() => read('P6\n1 1\n255 ', [1, 10, 3])).toThrow('1 bytes of pixels');
  });

  it('warns about what Solstice reads otherwise than the format (D17)', () => {
    expect(read('P6\n1 1\n65535\n', [0, 1, 0, 2, 0, 3]).warnings).toEqual([
      expect.stringContaining('low byte first'),
    ]);
    expect(read('P3\n1 1\n100\n1 2 3\n').warnings).toEqual([
      expect.stringContaining('the maximum value is 100, but Solstice divides the values by 255'),
    ]);
    // 129 numbers of 3 digits: 515 characters, read as 511 and 4.
    const row = Array(129).fill('127').join(' ');
    expect(read(`P3\n43 1\n255\n${row}\n`).warnings).toEqual([]); // cut at a space
    expect(read(`P3\n43 1\n255\n ${row}\n`).warnings).toEqual([
      expect.stringContaining('more than 511 characters'),
    ]);
  });
});
