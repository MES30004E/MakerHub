import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';
import { demoPassword, seedDemo } from './demo-data.mjs';

process.umask(0o077);
const port = Number(process.env.MAKERHUB_DEMO_PORT ?? '4181');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a demo port between 1024 and 65535.');
const root = mkdtempSync(join(tmpdir(),'makerhub-demo-'));
const app = createApp({ root,origin:'http://127.0.0.1:' + port,demo:true });
async function stop() {
  await app.close();
  rmSync(root,{ recursive:true,force:true });
}
try {
  seedDemo(app.db);
  await app.listen(port);
  console.log('MakerHub demo at ' + app.origin);
  console.log('Demo usernames: owner, friend, visitor');
  console.log('Demo password: ' + demoPassword);
} catch (error) {
  await stop();
  throw error;
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => void stop());
