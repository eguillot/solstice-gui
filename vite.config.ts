import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Relative base so the build works both at the root of a domain and under
// a GitHub Pages project path (https://<user>.github.io/solstice-gui/).
export default defineConfig({
  base: './',
  plugins: [react()],
  // The lazily loaded three.js chunk is ~0.9 MB by nature (ADR 0003).
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
