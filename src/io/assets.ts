/**
 * Files opened together with a scene (folder or multi-file selection), and
 * resolution of the relative paths found in it (`stl.path`, `normal_map.path`).
 *
 * spec: solstice-format.md#stl — Solstice resolves relative paths against the
 * working directory of the `solstice` process (OPEN_QUESTIONS Q5). We resolve
 * them against the YAML file's folder, the usual place to run Solstice from,
 * and fall back to a unique file-name match.
 */
export type AssetFiles = ReadonlyMap<string, Blob>;

export interface Resolution {
  /** Key in the asset map, when found. */
  key?: string;
  /** How it was found: exact relative path, or by file name only. */
  how?: 'path' | 'name';
}

/** Normalise to forward slashes and resolve `.` / `..` segments. */
export function normalizePath(path: string): string {
  const absolute = path.startsWith('/');
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop();
    else out.push(part);
  }
  return (absolute ? '/' : '') + out.join('/');
}

export function dirname(path: string): string {
  const p = normalizePath(path);
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

export function basename(path: string): string {
  const p = normalizePath(path);
  return p.slice(p.lastIndexOf('/') + 1);
}

function isAbsolute(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}

/** Resolve `ref` (as written in the YAML) for the scene at `yamlPath`. */
export function resolveAsset(files: AssetFiles, yamlPath: string, ref: string): Resolution {
  if (!isAbsolute(ref)) {
    const dir = dirname(yamlPath);
    const key = normalizePath(dir ? `${dir}/${ref}` : ref);
    if (files.has(key)) return { key, how: 'path' };
  }
  const name = basename(ref);
  const matches = [...files.keys()].filter((k) => basename(k) === name);
  const [only, ...others] = matches;
  return only !== undefined && others.length === 0 ? { key: only, how: 'name' } : {};
}
