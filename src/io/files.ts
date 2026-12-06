/**
 * Read a file as UTF-8 text without dropping a leading BOM, so that export is
 * byte-for-byte identical (ADR 0002). `Blob.text()` would strip it.
 */
export async function readTextFile(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer();
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer);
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

/** True for file names we accept as Solstice scenes. */
export function isYamlFile(name: string): boolean {
  return /\.ya?ml$/i.test(name);
}
