import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backupWorkspace } from '../server/backup.mjs';
import { digest } from '../server/files.mjs';
import { setup } from './fixtures/workshop.mjs';

const project = join(import.meta.dirname,'..'),name = 'daily-20270101-033000';
const freePort = () => new Promise(resolve => { const probe = createServer().listen(0,'127.0.0.1',() => { const { port } = probe.address();probe.close(() => resolve(port)); }); });

async function gs65(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(),'makerhub-rehearse-')));
  const at = (...parts) => join(root,...parts);
  const PORT = String(await freePort());
  for (const folder of ['bin','running','home/makerhub-upload','opt/makerhub/store/data','opt/makerhub/store/backups']) mkdirSync(at(folder),{ recursive:true });
  const programs = {
    // Once the script gives sudo up, using it again would ask for the password.
    sudo:'case $1 in -v) rm -f $T/locked; exit 0 ;; -k) touch $T/locked; exit 0 ;; esac; [ ! -e $T/locked ] || { echo "asked for the password again"; exit 1; }; exec "$@"',chown:'exit 0',sleep:'exit 0',
    docker:'exec ' + process.execPath + ' ' + JSON.stringify(join(project,'tests/fixtures/docker.mjs')) + ' "$@"',
    curl:'for url; do :; done; case "$url" in */api/health|*/) printf 200 ;; *) printf 401 ;; esac',
  };
  for (const [name,body] of Object.entries(programs)) { writeFileSync(at('bin',name),'#!/bin/bash\n' + body + '\n');chmodSync(at('bin',name),0o755); }
  writeFileSync(at('server.sh'),readFileSync(join(project,'deploy/server.sh'),'utf8').replace('base=/opt/makerhub','base=' + at('opt/makerhub')));
  writeFileSync(at('opt/makerhub/image'),'makerhub:7\n');
  writeFileSync(at('running/makerhub'),'{}');
  writeFileSync(at('opt/makerhub/store/data/makerhub.sqlite'),'live records');

  const app = await setup(t);
  const made = (await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } })).value;
  await app.api('files?' + new URLSearchParams({ target:'projects',id:made.id,name:'notes.txt' }),{ cookie:app.owner,raw:Buffer.from('synthetic notes') });
  const backup = at('opt/makerhub/store/backups',name);
  backupWorkspace(app.db,app.root,backup);
  const run = (env = {}) => {
    const result = spawnSync('bash',[at('server.sh'),'rehearse','workshop-test.duckdns.org','1','Asia/Singapore'],{ encoding:'utf8',env:{ PATH:at('bin') + ':' + process.env.PATH,HOME:at('home'),T:root,PROJECT:project,PORT,...env } });
    return { ok:result.status === 0,output:result.stdout + result.stderr };
  };
  t.after(() => { run({ FAIL:'restore' });rmSync(root,{ recursive:true,force:true }); });
  return { at,run,backup,log:() => readFileSync(at('docker.log'),'utf8'),
    untouched() {
      assert.equal(readFileSync(at('opt/makerhub/store/data/makerhub.sqlite'),'utf8'),'live records');
      assert.deepEqual(readdirSync(at('running')),['makerhub'],'only the live MakerHub is left running');
      assert.deepEqual(readdirSync(at('opt/makerhub')).sort(),['image','store'],'the temporary folder is gone');
      assert.deepEqual(readdirSync(at('opt/makerhub/store')).sort(),['backups','data']);
    } };
}

test('a practice restore starts a sealed-off MakerHub from the newest backup and clears up',async t => {
  const { run,log,untouched,backup,at } = await gs65(t);
  const before = digest(readFileSync(join(backup,'makerhub.sqlite')));
  // Something left by a rehearsal that was interrupted, such as by a power cut.
  mkdirSync(at('opt/makerhub/rehearsal.left'));
  const result = run();
  assert.ok(result.ok,result.output);
  assert.match(result.output,/1 project, 0 print requests, 0 stock items and 1 attached file/);
  assert.match(result.output,/Practice restore passed/);
  untouched();
  assert.equal(digest(readFileSync(join(backup,'makerhub.sqlite'))),before);
  const starts = log().split('\n').filter(line => line.startsWith('run '));
  assert.equal(starts.length,2);
  for (const start of starts) {
    assert.match(start,/--network none/);
    assert.doesNotMatch(start,/--publish|-p \d|google|docker\.sock/);
    assert.ok(!start.includes('/store/data') && !start.includes('store:'),'the live records are never connected');
  }
  assert.match(starts[0],/backups\/daily-20270101-033000:\/backup:ro/);
  assert.doesNotMatch(starts[1],/backups/);
});

test('a backup that cannot be restored or started is reported and leaves nothing behind',async t => {
  const { run,untouched,backup } = await gs65(t);
  for (const [FAIL,message] of [['restore',/could not be restored/],['start',/did not start/]]) {
    const result = run({ FAIL });
    assert.equal(result.ok,false,FAIL);
    assert.match(result.output,message);
    untouched();
  }
  writeFileSync(join(backup,'blobs',readdirSync(join(backup,'blobs'))[0]),'altered notes!!');
  const damaged = run();
  assert.equal(damaged.ok,false);
  assert.match(damaged.output,/could not be restored/);
  untouched();
  rmSync(backup,{ recursive:true });
  assert.match(run().output,/no finished backup/);
  assert.ok(!existsSync(backup));
});
