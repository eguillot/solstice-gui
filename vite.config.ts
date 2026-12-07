import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Relative base so the build works both at the root of a domain and under
// a GitHub Pages project path (https://<user>.github.io/solstice-gui/).
export default defineConfig({
  base: './',
  plugins: [react()],
  // The lazily loaded 3D chunk is ~1 MB by nature: three.js (ADR 0003) and
  // clipper2-ts (ADR 0005).
  build: { chunkSizeWarningLimit: 1100 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
