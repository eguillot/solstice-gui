import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { thirdPartyLicenses } from './scripts/third-party-licenses';

/** Commit being built, for the default spec links (EMBEDDING.md, "Spec links"); null outside git. */
function commit(): string | null {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

// Two builds:
// - `vite build`: the standalone app, in dist/. Relative base so it works both
//   at the root of a domain and under a GitHub Pages project path.
// - `vite build --mode lib`: the library for host pages (ADR 0006), in
//   dist/lib/: one ES module with React bundled inside, lazy chunks imported
//   relatively to it (so resolved from its URL, under any base path), and
//   style.css.
export default defineConfig(({ command, mode }) => {
  const lib = mode === 'lib';
  const sha = command === 'build' ? commit() : null;
  return {
    base: './',
    plugins: [react(), thirdPartyLicenses()],
    define: {
      // A build links to the spec of its own commit; dev and tests use `main`.
      ...(sha ? { __SOLSTICE_GUI_COMMIT__: JSON.stringify(sha) } : {}),
      // A library is not processed again by the host's bundler: React must
      // see its production build.
      ...(lib ? { 'process.env.NODE_ENV': JSON.stringify('production') } : {}),
    },
    build: lib
      ? {
          outDir: 'dist/lib',
          lib: {
            entry: 'src/lib.ts',
            formats: ['es'],
            fileName: 'solstice-gui',
            cssFileName: 'style',
          },
          chunkSizeWarningLimit: 1400,
        }
      : // The largest lazy chunk is a CAD part of an example (MICROSOL-R, 1.3 MB).
        // The lazily loaded 3D chunk is ~1 MB by nature: three.js (ADR 0003) and
        // clipper2-ts (ADR 0005).
        { chunkSizeWarningLimit: 1400 },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
      exclude: ['e2e/**', 'node_modules/**'],
    },
  };
});
