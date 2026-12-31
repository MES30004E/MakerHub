import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { backupWorkspace } from '../server/backup.mjs';
import { setup } from './fixtures/workshop.mjs';

test('server readings require owner access and reflect the newest completed backup',async t => {
  const app = await setup(t);
  const directory = join(app.root,'backups');
  assert.equal((await app.api('server-status')).status,401);
  assert.equal((await app.api('server-status',{ cookie:await app.signIn('friend') })).status,403);
  const initial = await app.api('server-status',{ cookie:app.owner });
  assert.equal(initial.status,200);
  assert.ok(initial.value.storage.capacity > 0);
  assert.ok(initial.value.storage.available >= 0 && initial.value.storage.available <= initial.value.storage.capacity);
  assert.deepEqual(initial.value.backup,{ state:'unconfigured' });

  const configured = await setup(t,{ backupDirectory:directory });
  const read = async () => (await configured.api('server-status',{ cookie:configured.owner })).value.backup;
  assert.deepEqual(await read(),{ state:'none' });
  const older = join(directory,'daily-20261231-210000');
  backupWorkspace(configured.db,configured.root,older);
  const manifest = join(older,'manifest.json');
  const olderAt = new Date(Date.now() - 120_000).toISOString();
  writeFileSync(manifest,JSON.stringify({ ...JSON.parse(readFileSync(manifest,'utf8')),createdAt:olderAt }));
  assert.equal((await read()).completedAt,olderAt);
  assert.ok((await read()).ageSeconds >= 120);

  // Only completed backups count, and the manifest time wins over the local time in a folder name.
  mkdirSync(join(directory,'daily-20261231-230000'));
  const newest = backupWorkspace(configured.db,configured.root,join(directory,'before-20261231200000'));
  assert.equal((await read()).completedAt,newest.createdAt);
});
