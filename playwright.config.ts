import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.journey.ts',
  timeout: 45_000,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL,
    baseURL: 'http://127.0.0.1:4173',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
})
