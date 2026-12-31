import { createApp } from './app.mjs';
import { listenConfig, workspaceRoot } from './config.mjs';

process.umask(0o077);
const { host, port, origin, trustProxy } = listenConfig();
const app = createApp({ root: workspaceRoot(), origin, trustProxy, backupDirectory:process.env.MAKERHUB_BACKUP_DIR,
  apps:{ directory:process.env.MAKERHUB_APPS_DIR || null } });
try {
  if (!app.db.prepare("SELECT 1 FROM accounts WHERE role='owner'").get()) {
    throw new Error('Create an owner account first with npm run admin -- account owner owner');
  }
  await app.listen(port, host);
  console.log('MakerHub listening at ' + app.origin);
} catch (error) {
  await app.close();
  throw error;
}
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => void app.close());
