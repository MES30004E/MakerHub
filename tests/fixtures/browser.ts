import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

export const demoOrigin = () => 'http://127.0.0.1:' + (4200 + test.info().parallelIndex);

/** Gives each test process its own demo and database, so journeys can run at the same time. */
export const test = base.extend<object,{ demo: string }>({
  demo:[async ({},use,info) => {
    const port = 4200 + info.parallelIndex;
    const server = spawn(process.execPath,['scripts/demo.mjs'],{ stdio:['ignore','ignore','pipe'],env:{ ...process.env,
      MAKERHUB_DEMO_PORT:String(port),MAKERHUB_OLLAMA_PORT:'4197',
      MAKERHUB_TEST_AUTH_URL:'http://127.0.0.1:4198',MAKERHUB_TEST_AUTH_KEY:'sb_publishable_fixture',MAKERHUB_TEST_AUTH_GOOGLE:'true' } });
    const stopped = once(server,'exit');
    let problems = '';
    server.stderr.on('data',chunk => { problems += chunk; });
    const origin = 'http://127.0.0.1:' + port;
    try {
      const deadline = Date.now() + 20_000;
      // A server left on this port must not stand in for ours, so check our own process is still running.
      while (!(await fetch(origin + '/api/health').then(response => response.ok,() => false))) {
        if (server.exitCode !== null || Date.now() > deadline) throw new Error('The test demo did not start on port ' + port + '. ' + problems);
        await new Promise(resolve => setTimeout(resolve,50));
      }
      await new Promise(resolve => setTimeout(resolve,50));
      if (server.exitCode !== null) throw new Error('Port ' + port + ' is already in use. ' + problems);
      await use(origin);
    } finally {
      if (server.exitCode === null) server.kill('SIGTERM');
      await stopped;
    }
  },{ scope:'worker' }],
  baseURL:async ({ demo },use) => { await use(demo); },
});
