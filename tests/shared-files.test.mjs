import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeHost } from './fixtures/desktop/desktop.mjs';
import { setup } from './fixtures/workshop.mjs';

const stl = text => 'solid ' + text + '\nendsolid ' + text + '\n';

async function sharing(t) {
  const host = await fakeHost();
  t.after(() => host.close());
  const app = await setup(t,{ apps:{ directory:host.directory,ports:host.ports } });
  const project = (await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } })).value;
  const upload = async (name,text,target = 'projects',id = project.id) => (await app.api('files?' + new URLSearchParams({ target,id,name }),{ cookie:app.owner,raw:Buffer.from(text) })).value;
  const folder = join(host.directory,'shared');
  return { host,app,project,upload,folder,at:name => join(folder,name),
    list:async cookie => (await app.api('applications/shared',{ cookie:cookie ?? app.owner })).value,
    share:(id,cookie = app.owner) => app.api('files/' + id + '/share',{ cookie,data:{} }),
    bring:(name,data = {},cookie = app.owner) => app.api('files/import',{ cookie,data:{ target:'projects',id:project.id,name,...data } }) };
}

test('a file is shared with the applications without replacing their work',async t => {
  const { upload,share,at,folder,list } = await sharing(t);
  const file = await upload('clip.stl',stl('one'));
  assert.deepEqual((await share(file.id)).value,{ name:'clip.stl' });
  assert.equal(readFileSync(at('clip.stl'),'utf8'),stl('one'));
  assert.equal(statSync(at('clip.stl')).mode & 0o777,0o666,'the application can save over it');
  assert.deepEqual((await share(file.id)).value,{ name:'clip.stl' },'the same contents are not copied twice');

  writeFileSync(at('clip.stl'),stl('edited in FreeCAD'));
  assert.deepEqual((await share(file.id)).value,{ name:'clip (2).stl' });
  assert.equal(readFileSync(at('clip.stl'),'utf8'),stl('edited in FreeCAD'));
  assert.deepEqual(readdirSync(folder).sort(),['clip (2).stl','clip.stl'],'no working files are left');
  assert.equal((await list()).length,2);
});

test('a design comes back as a new version of the attachment',async t => {
  const { app,upload,share,at,bring,list,project } = await sharing(t);
  await share((await upload('clip.stl',stl('one'))).id);
  writeFileSync(at('clip.stl'),stl('two'));
  writeFileSync(at('lamp.FCStd'),Buffer.from('504b0304aa','hex'));
  writeFileSync(at('settings.ini'),'x');
  writeFileSync(at('huge.stl'),'');truncateSync(at('huge.stl'),21 * 1024 * 1024);
  utimesSync(at('clip.stl'),new Date('2027-01-02'),new Date('2027-01-02'));
  const rows = await list();
  assert.deepEqual(rows[0],{ name:'clip.stl',size:stl('two').length,modifiedAt:'2027-01-02T00:00:00.000Z' },'the newest is first');
  assert.deepEqual(rows.map(row => row.name).sort(),['clip.stl','huge.stl','lamp.FCStd'],'only design files are listed');

  const added = await bring('clip.stl');
  assert.deepEqual([added.status,added.value.version,added.value.name],[201,2,'clip.stl']);
  assert.equal((await bring('clip.stl')).status,200);
  assert.equal((await bring('lamp.FCStd')).status,201);
  assert.equal((await bring('huge.stl')).status,413);
  assert.equal((await bring('settings.ini')).status,404);
  assert.equal((await bring('missing.stl')).status,404);
  writeFileSync(at('bad.stl'),'not a model');
  assert.equal((await bring('bad.stl')).status,400);
  assert.equal((await app.api('files?' + new URLSearchParams({ target:'projects',id:project.id }),{ cookie:app.owner })).value.length,3);
  const bytes = await fetch(app.origin + '/api/applications/download?name=clip.stl',{ headers:{ Cookie:app.owner,Connection:'close' } });
  assert.match(bytes.headers.get('content-disposition'),/^attachment/);
  assert.equal(await bytes.text(),stl('two'));
});

test('nothing in the folder can point MakerHub at another file',async t => {
  const { app,at,folder,bring,list,upload,share,host } = await sharing(t);
  const outside = join(host.directory,'private.stl');
  writeFileSync(outside,stl('private'));
  symlinkSync(outside,at('link.stl'));
  mkdirSync(at('folder.stl'));
  spawnSync('mkfifo',[at('pipe.stl')]);
  writeFileSync(at('.hidden.stl'),stl('hidden'));
  assert.deepEqual(await list(),[]);
  for (const name of ['link.stl','folder.stl','pipe.stl','.hidden.stl','../private.stl','folder.stl/x.stl','/etc/hosts','','a\u0000.stl']) {
    const result = await bring(name);
    assert.ok([400,404].includes(result.status),name + ' ' + result.status);
    assert.notEqual((await fetch(app.origin + '/api/applications/download?' + new URLSearchParams({ name }),{ headers:{ Cookie:app.owner,Connection:'close' } })).status,200,name);
  }
  // Sending a file where a link is waiting must not write through it.
  symlinkSync(outside,at('clip.stl'));
  assert.deepEqual((await share((await upload('clip.stl',stl('mine'))).id)).value,{ name:'clip (2).stl' });
  assert.equal(readFileSync(outside,'utf8'),stl('private'));
  assert.ok(existsSync(folder));
  linkSync(outside,at('plain.stl'));
  assert.equal((await list()).length,2);
});

test('only the owner can use the shared folder',async t => {
  const { app,upload,share,bring,at } = await sharing(t);
  writeFileSync(at('clip.stl'),stl('one'));
  const file = await upload('lamp.stl',stl('lamp')),friend = await app.signIn('friend');
  const request = (await app.api('requests',{ cookie:friend,data:{ name:'Hook',modelUrl:'https://example.test/hook' } })).value;
  assert.equal((await app.api('applications/shared',{ cookie:friend })).status,403);
  assert.equal((await app.api('applications/download?name=clip.stl',{ cookie:friend })).status,403);
  assert.equal((await share(file.id,friend)).status,403);
  assert.equal((await bring('clip.stl',{ target:'requests',id:request.id },friend)).status,403);
  assert.equal((await app.api('applications/shared')).status,401);
  assert.equal((await app.api('session',{ cookie:app.owner })).value.applications,true);
  assert.equal((await app.api('session',{ cookie:friend })).value.applications,undefined);
  // A friend's model can go to the slicer.
  const model = (await app.api('files?' + new URLSearchParams({ target:'requests',id:request.id,name:'hook.stl' }),{ cookie:friend,raw:Buffer.from(stl('hook')) })).value;
  assert.deepEqual((await share(model.id)).value,{ name:'hook.stl' });
});

test('without applications there is no folder to use',async t => {
  const app = await setup(t);
  assert.equal((await app.api('applications/shared',{ cookie:app.owner })).status,409);
  assert.equal((await app.api('session',{ cookie:app.owner })).value.applications,undefined);
});
