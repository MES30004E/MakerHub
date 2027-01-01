import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createAccount, replacePassword } from './auth.mjs';
import { backupWorkspace, rehearseRestore, restoreWorkspace } from './backup.mjs';
import { workspaceRoot } from './config.mjs';
import { atomic, openWorkspace } from './db.mjs';

process.umask(0o077);
const amount = (count, one, many = one + 's') => count + ' ' + (count === 1 ? one : many);
const [command, first, second] = process.argv.slice(2);
const root = workspaceRoot();

function withDatabase(task, mustExist = false) {
  if (mustExist && !existsSync(join(root, 'makerhub.sqlite'))) throw new Error('Workspace database does not exist.');
  const db = openWorkspace(root);
  try { return task(db); }
  finally { db.close(); }
}

try {
  if (command === 'account' && ['owner','friend'].includes(first) && second) {
    const password = randomBytes(24).toString('base64url');
    withDatabase(db => createAccount(db, second, first, password));
    console.log('Username', second);
    console.log('Generated password', password);
  } else if (command === 'password' && first && !second) {
    const password = randomBytes(24).toString('base64url');
    withDatabase(db => atomic(db, () => replacePassword(db, first, password)), true);
    console.log('Generated password', password);
    console.log('Passkeys, recovery codes, the recovery email and the Google connection were removed. Set them up again in Settings after signing in.');
  } else if (command === 'revoke-sessions' && first && !second) {
    const result = withDatabase(db => atomic(db, () => db.prepare('DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username=?)').run(first)), true);
    console.log('Sessions revoked', result.changes);
  } else if (command === 'backup' && first && !second) {
    const manifest = withDatabase(db => backupWorkspace(db, root, first), true);
    console.log('Backup created with ' + manifest.blobs.length + ' unique attachments.');
  } else if (command === 'restore' && first && second) {
    const manifest = restoreWorkspace(first, second);
    console.log('Restored schema ' + manifest.schema + ' with ' + manifest.blobs.length + ' verified attachments.');
  } else if (command === 'check' && first && !second) {
    const { createdAt, projects, requests, inventory, files } = rehearseRestore(first);
    console.log('Made ' + new Date(createdAt).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) + '. It can be restored, and holds ' +
      [amount(projects, 'project'), amount(requests, 'print request'), amount(inventory, 'stock item')].join(', ') + ' and ' + amount(files, 'attached file') + '.');
    const days = Math.floor((Date.now() - Date.parse(createdAt)) / 86_400_000);
    if (days >= 2) console.log('WARNING: this backup is ' + days + ' days old. The nightly backup may have stopped, so check status.');
  } else {
    throw new Error('Commands: account <owner|friend> <username>, password <username>, revoke-sessions <username>, backup <new-directory>, restore <backup-directory> <new-directory>, check <backup-directory>.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
