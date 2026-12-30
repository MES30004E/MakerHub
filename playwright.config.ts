import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const channel = process.env.MAKERHUB_PLAYWRIGHT_CHANNEL;
export default defineConfig({
  testDir: './tests',
  testMatch: 'browser.spec.ts',
  // Screenshots and traces are written constantly, which is slow on an external drive.
  outputDir: join(tmpdir(),'makerhub-browser-results'),
  // Every worker starts its own demo in tests/fixtures/browser.ts, so tests share no records.
  fullyParallel: true,
  workers: Math.max(1,Math.min(5,Math.floor(availableParallelism() / 2))),
  retries: 0,
  reporter: 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', ...(channel ? { channel } : {}) },
  projects: [
    { name:'desktop',use:{ ...devices['Desktop Chrome'],viewport:{width:1440,height:1000} } },
    { name:'mobile',use:{ ...devices['Pixel 5'],viewport:{width:390,height:844} } },
  ],
  webServer: [
    { command:'node tests/fixtures/auth/serve.mjs',url:'http://127.0.0.1:4198/auth/v1/settings',reuseExistingServer:false },
    { command:'node tests/fixtures/purchasing/vision-worker.mjs',url:'http://127.0.0.1:4197/api/version',reuseExistingServer:false },
  ],
});
