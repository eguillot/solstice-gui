/**
 * Read a PPM image as Solstice does, to say whether it will load a
 * `normal_map`. spec: solstice-format.md#normal-map ([RSYS] `src/image.c`,
 * `image_read_ppm_stream`). The pixels are checked, not kept.
 */
export interface PpmInfo {
  width: number;
  height: number;
  /** What Solstice accepts but reads otherwise than the PPM format says (D17). */
  warnings: string[];
}

/** Characters `fgets` reads at once, at most: the parser's buffer less its final NUL. */
const LINE = 511;
const [TAB, NEWLINE, SPACE, HASH] = [9, 10, 32, 35];
const isBlank = (c: number | undefined) => c === SPACE || c === TAB || c === NEWLINE;

/** `parser_next_token`: words split at spaces, tabs and newlines; `#` ends the line read. */
class Tokens {
  /** Next byte to read: after a token, `end` is where binary pixels start. */
  private at = 0;
  end = 0;
  /** A line longer than the buffer was cut inside a word. */
  cut = false;

  constructor(private readonly bytes: Uint8Array) {}

  next(): string | undefined {
    const { bytes } = this;
    for (;;) {
      while (this.at < this.end && isBlank(bytes[this.at])) this.at++;
      if (this.at < this.end && bytes[this.at] !== HASH) break;
      // The rest of the line is a comment, or there is none: read the next one.
      if (this.end >= bytes.length) return undefined;
      this.at = this.end;
      const limit = Math.min(this.at + LINE, bytes.length);
      while (this.end < limit && bytes[this.end++] !== NEWLINE);
    }
    const from = this.at;
    while (this.at < this.end && !isBlank(bytes[this.at])) this.at++;
    if (this.at === this.end && this.end < bytes.length && !isBlank(bytes[this.end]))
      this.cut = true;
    return String.fromCharCode(...bytes.subarray(from, this.at));
  }

  /** `cstr_to_ulong`, `cstr_to_uint`: a carriage return after the digits is refused. */
  integer(what: string): number {
    const word = this.next();
    if (word === undefined) throw new Error(`${what} is missing: the file is too short`);
    if (/^\+?\d+$/.test(word)) return Number(word);
    throw new Error(
      word.endsWith('\r')
        ? 'Windows line ends (CRLF), which Solstice does not read: save it with LF line ends'
        : `${what} must be an integer, found ${JSON.stringify(word.slice(0, 20))}`,
    );
  }
}

export function readPpm(data: ArrayBuffer): PpmInfo {
  const bytes = new Uint8Array(data);
  const tokens = new Tokens(bytes);
  const id = tokens.next();
  if (id === 'P3\r' || id === 'P6\r')
    throw new Error(
      'Windows line ends (CRLF), which Solstice does not read: save it with LF line ends',
    );
  if (id !== 'P3' && id !== 'P6') throw new Error('not a PPM image (it must start with P3 or P6)');
  const width = tokens.integer('the width');
  const height = tokens.integer('the height');
  const max = tokens.integer('the maximum value');
  if (width === 0 || height === 0) throw new Error('the image is empty');
  if (max === 0 || max > 65535) throw new Error('the maximum value must be in [1, 65535]');

  const warnings: string[] = [];
  const wide = max > 255;
  const full = wide ? 65535 : 255;
  const samples = width * height * 3;
  if (id === 'P6') {
    // The pixels follow the line that holds the maximum value, wherever it ends.
    const expected = samples * (wide ? 2 : 1);
    const found = bytes.length - tokens.end;
    if (found < expected)
      throw new Error(
        `${found} bytes of pixels where ${width} × ${height} pixels take ${expected}`,
      );
    if (wide)
      warnings.push(
        'a 16-bit binary PPM: Solstice reads each value low byte first on a PC, where the format writes the high byte first, so the normals are wrong. Save it in 8 bits, or as text (P3)',
      );
  } else {
    for (let i = 0; i < samples; i++) {
      const value = tokens.integer(`value ${i + 1} of ${samples}`);
      if (value > full) throw new Error(`the value ${value} is above ${full}`);
    }
    if (tokens.cut)
      warnings.push(
        `a line of more than ${LINE} characters: Solstice cuts it, and a number cut in two is read as two. Use shorter lines`,
      );
  }
  if (max !== full)
    warnings.push(
      `the maximum value is ${max}, but Solstice divides the values by ${full} whatever it is`,
    );
  return { width, height, warnings };
}
