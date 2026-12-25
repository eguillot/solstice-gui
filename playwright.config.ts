import { defineConfig, devices } from '@playwright/test';

// Smoke tests against the production build (same output as GitHub Pages).
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    // The app follows the system: night, except where a test says otherwise.
    colorScheme: 'dark',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /mobile\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1400, height: 850 },
        // Software WebGL so the 3D view renders on CI machines without a GPU.
        launchOptions: { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    },
    // Phone and tablet (docs/ROADMAP.md "Phones and tablets"): device metrics,
    // touch and mobile viewport, rendered by Chromium like the desktop project.
    ...(['iPhone 16 Pro', 'iPad (gen 7)'] as const).map((name) => ({
      name,
      testMatch: /mobile\.spec\.ts/,
      use: {
        ...devices[name],
        defaultBrowserType: 'chromium' as const,
        launchOptions: { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    })),
  ],
  webServer: {
    // build:lib too: e2e/host.spec.ts loads dist/lib in a host page.
    command: 'npm run build && npm run build:lib && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
