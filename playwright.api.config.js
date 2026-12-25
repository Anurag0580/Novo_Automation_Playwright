// @ts-check
// STG-only, read-only API tests. Run with: npm run test:api:stg
import { defineConfig } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

export default defineConfig({
  testDir: './tests/api',
  testMatch: 'novo-now-showing.api.spec.ts',
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: 'test-results',
  use: { trace: 'off' },
});
