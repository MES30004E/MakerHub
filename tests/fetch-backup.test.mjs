import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backupWorkspace } from '../server/backup.mjs';
import { setup } from './fixtures/workshop.mjs';

const project = join(import.meta.dirname,'..');
const older = 'before-20270102000000',newest = 'daily-20270101-033000';

function redate(folder,createdAt) {
  const path = join(folder,'manifest.json');
  writeFileSync(path,JSON.stringify({ ...JSON.parse(readFileSync(path,'utf8')),createdAt },null,2) + '\n');
}

/** Runs the real scripts with this computer standing in for both the Mac and the server. */
async function computers(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(),'makerhub-fetch-')));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  const at = (...parts) => join(root,...parts);
  for (const folder of ['bin','mac/.local','home','server','tmp']) mkdirSync(at(folder),{ recursive:true });
  for (const folder of ['deploy','server','shared']) cpSync(join(project,folder),at('mac',folder),{ recursive:true });
  for (const file of ['node_modules','package.json']) symlinkSync(join(project,file),at('mac',file));
  const script = at('mac/deploy/server.sh');
  writeFileSync(script,readFileSync(script,'utf8').replace('base=/opt/makerhub','base=' + at('opt/makerhub')));
  writeFileSync(at('mac/.local/gs65.env'),'MAKERHUB_SERVER=someone@server.test\nMAKERHUB_SITE=workshop-test.duckdns.org\nMAKERHUB_TIMEZONE=Asia/Singapore\n');
  const programs = {
    sudo:'case $1 in -v|-k) exit 0 ;; esac; [ -z "${REFUSE:-}" ] || exit 1; exec "$@"',
    node:'echo "$TMPDIR $*" >> "$LOG.node"; exec ' + process.execPath + ' "$@"',
    ssh:'echo "$*" >> "$LOG"; case "$*" in *"-O "*) exit 0 ;; esac; for last; do :; done; cd "$SERVER_HOME" && HOME=$SERVER_HOME bash -c "$last"; code=$?; case "$last" in "cat "*) [ -z "${CUT:-}" ] || exit 1 ;; esac; exit $code',
  };
  for (const [name,body] of Object.entries(programs)) { writeFileSync(at('bin',name),'#!/bin/bash\n' + body + '\n');chmodSync(at('bin',name),0o755); }

  const app = await setup(t);
  const made = (await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } })).value;
  await app.api('files?' + new URLSearchParams({ target:'projects',id:made.id,name:'notes.txt' }),{ cookie:app.owner,raw:Buffer.from('synthetic notes') });
  const backups = at('opt/makerhub/store/backups');
  mkdirSync(backups,{ recursive:true });
  backupWorkspace(app.db,app.root,join(backups,older));
  await app.api('projects',{ cookie:app.owner,data:{ name:'Desk' } });
  backupWorkspace(app.db,app.root,join(backups,newest));
  // Names use different clocks, so only the time inside a backup says which is newer.
  redate(join(backups,older),new Date(Date.now() - 5 * 3600_000).toISOString());
  redate(join(backups,newest),new Date(Date.now() - 3600_000).toISOString());
  const kept = at('MakerHub backups');
  return { at,backups,kept,
    copies:() => existsSync(kept) ? readdirSync(kept) : [],
    checkedIn:() => readFileSync(at('ssh.log.node'),'utf8').split('\n').find(line => line.includes('admin.mjs check')),
    run(env = {}) {
      const result = spawnSync('bash',[at('mac/deploy/gs65.sh'),'fetch'],{ encoding:'utf8',env:{ PATH:at('bin') + ':' + process.env.PATH,HOME:at('home'),TMPDIR:at('tmp') + '/',SERVER_HOME:at('server'),LOG:at('ssh.log'),...env } });
      return { ok:result.status === 0,output:result.stdout + result.stderr };
    },
    leftovers:() => [...readdirSync(at('tmp')),...readdirSync(at('server/makerhub-upload')).filter(name => name.includes('backup'))] };
}

test('the newest backup is copied to the Mac and proved to restore',async t => {
  const { run,copies,kept,leftovers,checkedIn,at } = await computers(t);
  const result = run();
  assert.ok(result.ok,result.output);
  assert.deepEqual(copies(),[newest]);
  assert.match(result.output,/2 projects/);
  assert.match(result.output,/1 attached file/);
  assert.match(result.output,/can be restored/);
  assert.ok(result.output.includes(kept),'it says where the copy is');
  assert.doesNotMatch(result.output,/WARNING/);
  assert.equal(statSync(kept).mode & 0o777,0o700);
  assert.equal(statSync(join(kept,newest)).mode & 0o077,0);
  assert.equal(statSync(join(kept,newest,'makerhub.sqlite')).mode & 0o077,0);
  assert.deepEqual(leftovers(),[],'no other copy is left on either computer');
  assert.ok(checkedIn().startsWith(kept + '/'),'the practice restore also uses the drive the copies are on');
  assert.deepEqual(readdirSync(at('home')),[],'nothing goes on the disk with the home folder');
  const again = run();
  assert.ok(again.ok,again.output);
  assert.deepEqual(copies(),[newest],'fetching it again replaces the same copy');
});

test('a damaged or cut-off backup is never kept',async t => {
  const { run,copies,backups,leftovers,at } = await computers(t);
  assert.ok(run().ok);
  const [blob] = readdirSync(join(backups,newest,'blobs'));
  writeFileSync(join(backups,newest,'blobs',blob),'altered notes!!');
  const later = 'daily-20270102-033000';
  renameSync(join(backups,newest),join(backups,later));
  for (const env of [{},{ CUT:'1' },{ REFUSE:'1' }]) {
    const result = run(env);
    assert.equal(result.ok,false,result.output);
    assert.match(result.output,/STOPPED/);
    assert.deepEqual(copies(),[newest],'the earlier good copy stays');
    assert.deepEqual(leftovers(),[]);
  }
  assert.ok(existsSync(join(backups,later)),'the server keeps its own backups');
  assert.ok(existsSync(at('opt/makerhub/store/backups',older)));
});

test('an unfinished backup is passed over and an old one is pointed out',async t => {
  const { run,copies,backups } = await computers(t);
  rmSync(join(backups,newest,'manifest.json'));
  redate(join(backups,older),new Date(Date.now() - 72 * 3600_000).toISOString());
  const result = run();
  assert.ok(result.ok,result.output);
  assert.deepEqual(copies(),[older]);
  assert.match(result.output,/WARNING: this backup is 3 days old/);
  rmSync(backups,{ recursive:true });
  const none = run();
  assert.equal(none.ok,false);
  assert.match(none.output,/no finished backup/);
});

test('copies go where the private settings say, and nowhere if that place is missing',async t => {
  const { run,copies,at,leftovers } = await computers(t);
  const settings = at('mac/.local/gs65.env'),chosen = at('Application Support/MakerHub/backups');
  writeFileSync(settings,readFileSync(settings,'utf8') + "MAKERHUB_BACKUPS='" + chosen + "'\n");
  const missing = run();
  assert.equal(missing.ok,false);
  assert.match(missing.output,/STOPPED: .*Application Support\/MakerHub is missing/);
  assert.equal(existsSync(at('ssh.log')),false,'it says so before asking for a password');
  mkdirSync(at('Application Support/MakerHub'),{ recursive:true });
  const result = run();
  assert.ok(result.ok,result.output);
  assert.deepEqual(readdirSync(chosen),[newest]);
  assert.deepEqual(copies(),[],'nothing goes in the usual place');
  assert.deepEqual(leftovers(),[]);
});
