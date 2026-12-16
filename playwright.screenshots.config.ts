import { devices } from '@playwright/test';
import base from './playwright.config';

// Captures the README screenshots and demo GIF from demo data, on the Vite dev server with
// the Tauri mock (never the native app, which would open a real vault). Not part of the
// test suite: run `npm run screenshots`, then see tests/screenshots/README.md.
export default {
  ...base,
  testDir: './tests/screenshots',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  outputDir: 'test-results/screenshots',
  use: { ...base.use, trace: 'off' as const },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        colorScheme: 'light' as const,
      },
    },
  ],
};
