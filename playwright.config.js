// @ts-check
import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';
import { logStartupEnvironmentBanner } from './tests/helpers/envLogger.js';

dotenv.config();

// 🔒 Validate env early
const frontendUrl = (process.env.FRONTEND_URL || process.env.PROD_FRONTEND_URL || '').trim();
if (!frontendUrl) {
  throw new Error('❌ Missing required FRONTEND_URL in .env file');
}
if (!process.env.PROD_NEW_BACKEND_URL || !process.env.PROD_NEW_BACKEND_URL.trim()) {
  throw new Error('❌ Missing required PROD_NEW_BACKEND_URL in .env file');
}
if (!process.env.mx_token) {
  throw new Error('❌ Missing required mx_token in .env file');
}

logStartupEnvironmentBanner();

export default defineConfig({
  testDir: './tests',
  // STG-only API tests run separately (npm run test:api:stg), not by default or in Jenkins.
  testIgnore: '**/novo-now-showing.api.spec.ts',

  timeout: 180000,
fullyParallel: false,
forbidOnly: !!process.env.CI,
retries: process.env.CI ? 2 : 0,
workers: 1,

 reporter: [
  ['list'],
  ['html', { open: 'never' }],
  ['json', { outputFile: 'playwright-report/results.json' }],
  ['junit', { outputFile: 'playwright-report/results.xml' }],
  ['allure-playwright', { outputFolder: 'allure-results' }],
],
  outputDir: 'test-results',

  use: {
    baseURL: frontendUrl,
    viewport: { width: 1920, height: 1080 },
    actionTimeout: 15000,
    navigationTimeout: 30000,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'on-first-retry',
  },

  expect: {
    timeout: 10000,
  },

  projects: [
    {
      name: 'chromium',
    },
    // {
    //   name: 'firefox',
    // },
    // {
    //   name: 'webkit',
    // },
  ],
});
