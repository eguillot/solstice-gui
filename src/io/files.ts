/**
 * Read a file as UTF-8 text without dropping a leading BOM, so that export is
 * byte-for-byte identical (ADR 0002). `Blob.text()` would strip it.
 */
export async function readTextFile(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer();
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer);
}

/** Whether `file` holds exactly `text` in UTF-8. */
export async function sameBytes(file: Blob, text: string): Promise<boolean> {
  const bytes = new TextEncoder().encode(text);
  if (file.size !== bytes.length) return false;
  const found = new Uint8Array(await file.arrayBuffer());
  return found.every((b, i) => b === bytes[i]);
}

/** Trigger a browser download of `text` (UTF-8, no added BOM). */
export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/yaml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Revoking synchronously can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
