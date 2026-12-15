import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the LOCAL Supabase stack (see tests/support/local.ts for the guard).
 * The app runs from the Vite dev server with apps/command/.env.local pointing at the local stack.
 * Each spec creates its own "[E2E]" fixtures through the local admin client and asserts on the
 * database, not only on what the UI shows.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  use: {
    baseURL: 'http://localhost:5181',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'npx vite --port 5181 --strictPort',
    url: 'http://localhost:5181/login',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
