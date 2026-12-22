import type { Plugin } from 'vite';

/**
 * Warns about chunks of code over `limitKb`, in place of Vite's own warning,
 * which would also count the example scenes: data, loaded only when chosen.
 */
export function chunkSizes(limitKb: number): Plugin {
  return {
    name: 'chunk-sizes',
    apply: 'build',
    config: () => ({ build: { chunkSizeWarningLimit: Infinity } }),
    writeBundle(_options, bundle) {
      for (const out of Object.values(bundle)) {
        if (out.type !== 'chunk') continue;
        if (out.moduleIds.some((id) => id.includes('/examples/'))) continue;
        const kb = Buffer.byteLength(out.code) / 1000;
        if (kb > limitKb) this.warn(`${out.fileName} is ${kb.toFixed(0)} kB (over ${limitKb} kB)`);
      }
    },
  };
}
