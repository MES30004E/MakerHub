import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';
import { backupWorkspace } from '../server/backup.mjs';
import { demoPassword, seedDemo } from './demo-data.mjs';

export async function startDemo({ google = null,mail = null,push = null,apps,stopped } = {}) {
  process.umask(0o077);
  const port = Number(process.env.MAKERHUB_DEMO_PORT ?? '4181');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a demo port between 1024 and 65535.');
  // Browsers only allow passkeys at a named address, so localhost lets the demo show them.
  const host = process.env.MAKERHUB_DEMO_HOST ?? '127.0.0.1';
  if (!['127.0.0.1','localhost','makerhub.localhost'].includes(host)) throw new Error('The demo only opens on this computer.');
  const root = mkdtempSync(join(tmpdir(),'makerhub-demo-'));
  const backupDirectory = process.env.MAKERHUB_DEMO_BACKUP === '1' ? join(root,'backups') : null;
  const app = createApp({ root,origin:'http://' + host + ':' + port,demo:true,google,mail,push,backupDirectory,apps });
  async function stop() {
    await app.close();
    await stopped?.();
    rmSync(root,{ recursive:true,force:true });
  }
  try {
    seedDemo(app.db);
    if (backupDirectory) {
      const stamp = new Date().toISOString().replace(/\D/g,'').slice(0,14);
      backupWorkspace(app.db,root,join(backupDirectory,'before-' + stamp));
    }
    await app.listen(port);
    console.log('MakerHub demo at ' + app.origin);
    console.log('Demo usernames: owner, friend, visitor');
    console.log('Demo password: ' + demoPassword);
  } catch (error) {
    await stop();
    throw error;
  }
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => void stop());
  // A test that is stopped by force cannot close its demo, so the demo leaves when the test's end of the pipe closes.
  if (process.env.MAKERHUB_DEMO_ATTACHED) process.stdin.once('end',() => void stop().then(() => process.exit())).resume().unref();
}

if (import.meta.main) await startDemo();
