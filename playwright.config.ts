import { defineConfig, devices } from '@playwright/test';

const desktopOrigin = 'http://127.0.0.1:4195';
const mobileOrigin = 'http://127.0.0.1:4196';
const channel = process.env.MAKERHUB_PLAYWRIGHT_CHANNEL;
export default defineConfig({
  testDir: './tests',
  testMatch: 'browser.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', ...(channel ? { channel } : {}) },
  projects: [
    { name:'desktop',use:{ ...devices['Desktop Chrome'],viewport:{width:1440,height:1000},baseURL:desktopOrigin } },
    { name:'mobile',use:{ ...devices['Pixel 5'],viewport:{width:390,height:844},baseURL:mobileOrigin } },
  ],
  webServer: [
    { command:'node tests/fixtures/auth/serve.mjs',url:'http://127.0.0.1:4198/auth/v1/settings',reuseExistingServer:false },
    { command:'node tests/fixtures/purchasing/vision-worker.mjs',url:'http://127.0.0.1:4197/api/version',reuseExistingServer:false },
    ...[desktopOrigin,mobileOrigin].map(origin => ({
      command:'node scripts/demo.mjs',url:origin + '/api/health',
      env:{ MAKERHUB_DEMO_PORT:new URL(origin).port,MAKERHUB_OLLAMA_PORT:'4197',
        MAKERHUB_TEST_AUTH_URL:'http://127.0.0.1:4198',MAKERHUB_TEST_AUTH_KEY:'sb_publishable_fixture',MAKERHUB_TEST_AUTH_GOOGLE:'true' },reuseExistingServer:false,timeout:20_000,
    })),
  ],
});
