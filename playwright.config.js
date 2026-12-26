const os = require('os');
const path = require('path');
require('./backend/node_modules/dotenv').config({ path: './backend/.env' });
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:4099',
    browserName: 'chromium',
    channel: 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node backend/database/migrate.js && node backend/server.js',
    url: 'http://127.0.0.1:4099/api/health',
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: '4099',
      DB_NAME: 'biftu_pharmacy_test',
      SESSION_SECRET: 'biftu-test-session-secret-0123456789abcdef',
      CUSTOMER_SESSION_SECRET: 'biftu-test-customer-secret-0123456789abcdef',
      PROOF_UPLOAD_DIR: path.join(os.tmpdir(), 'biftu-pharmacy-proof-tests'),
    },
  },
  globalSetup: './e2e/global-setup.js',
});