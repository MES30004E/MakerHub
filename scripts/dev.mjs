import { spawn } from 'node:child_process';
import { createApp } from '../server/app.mjs';
import { workspaceRoot } from '../server/config.mjs';

process.umask(0o077);
const app = createApp({ root:workspaceRoot(),origin:'http://127.0.0.1:4179' });
if (!app.db.prepare("SELECT 1 FROM accounts WHERE role='owner'").get()) {
  await app.close();
  throw new Error('Create an owner with npm run admin -- account owner owner');
}
await app.listen(4180);
const frontend = spawn(process.execPath,['node_modules/vite/bin/vite.js'],{ stdio:'inherit' });
frontend.once('exit',async code => { await app.close();process.exitCode = code ?? 0; });
frontend.once('error',async error => { await app.close();console.error(error.message);process.exitCode = 1; });
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => frontend.kill('SIGTERM'));
