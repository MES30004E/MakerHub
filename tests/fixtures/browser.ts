import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

export const demoOrigin = () => 'http://127.0.0.1:' + (4200 + test.info().parallelIndex);

async function withDemo(port: number,host: string,use: (origin: string) => Promise<void>,script = 'scripts/demo.mjs',extraEnv: NodeJS.ProcessEnv = {}) {
  const server = spawn(process.execPath,[script],{ stdio:['pipe','pipe','pipe'],env:{ ...process.env,MAKERHUB_DEMO_ATTACHED:'1',
    MAKERHUB_DEMO_PORT:String(port),MAKERHUB_DEMO_HOST:host,MAKERHUB_OLLAMA_PORT:'4197',
    MAKERHUB_TEST_AUTH_URL:'http://127.0.0.1:4198',MAKERHUB_TEST_AUTH_KEY:'sb_publishable_fixture',MAKERHUB_TEST_AUTH_GOOGLE:'true',...extraEnv } });
  const stopped = once(server,'exit');
  let problems = '';
  server.stderr.on('data',chunk => { problems += chunk; });
  const origin = 'http://' + host + ':' + port;
  try {
    // Only our own process can say this, so a server left on the port never stands in for it.
    const ready = new Promise<void>(resolve => { server.stdout.on('data',chunk => { if (String(chunk).includes('MakerHub demo at ' + origin)) resolve(); }); });
    const failed = stopped.then(() => { throw new Error('The test demo did not start on port ' + port + '. ' + problems); });
    failed.catch(() => {});
    await Promise.race([ready,failed]);
    await use(origin);
  } finally {
    if (server.exitCode === null) server.kill('SIGTERM');
    await stopped;
  }
}

/** Gives each test its own demo and database, so journeys can run at the same time and in any order. */
type MailDemo = { origin:string; mail:() => Promise<{ to:string;subject:string;text:string }[]> };

export const test = base.extend<{ demo: string; namedDemo: string; googleDemo: string; desktopDemo: string; mailDemo:MailDemo; pushDemo: string }>({
  demo:async ({},use,info) => withDemo(4200 + info.parallelIndex,'127.0.0.1',use),
  // Browsers refuse passkeys at a numeric address, so those journeys ask for a demo at localhost.
  namedDemo:async ({},use,info) => withDemo(4300 + info.parallelIndex,'localhost',use),
  googleDemo:async ({},use,info) => withDemo(4300 + info.parallelIndex,'localhost',use,'tests/fixtures/google/demo.mjs'),
  pushDemo:async ({},use,info) => withDemo(4300 + info.parallelIndex,'localhost',use,'tests/fixtures/push/demo.mjs'),
  mailDemo:async ({},use,info) => {
    const folder = await mkdtemp(join(tmpdir(),'makerhub-email-'));
    const outbox = join(folder,'outbox.jsonl');
    const mail:MailDemo['mail'] = async () => (await readFile(outbox,'utf8')).trim().split('\n').map(line => JSON.parse(line));
    try { await withDemo(4300 + info.parallelIndex,'localhost',origin => use({ origin,mail }),'tests/fixtures/mail/demo.mjs',{ MAKERHUB_TEST_OUTBOX:outbox }); }
    finally { await rm(folder,{ recursive:true,force:true }); }
  },
  // Applications have an address in front of MakerHub's own, which needs a name of its own on this computer.
  desktopDemo:async ({},use,info) => withDemo(4300 + info.parallelIndex,'makerhub.localhost',use,'tests/fixtures/desktop/demo.mjs'),
  baseURL:async ({ demo },use) => { await use(demo); },
});
