import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setup, withoutAccountSecurity } from './fixtures/workshop.mjs';

const png = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('synthetic picture')]);
const refused = async (call,status,pattern) => {
  const result = await call;
  assert.equal(result.status,status,JSON.stringify(result.value));
  if (pattern) assert.match(result.value.error,pattern);
};

async function workshop(t) {
  const app = await setup(t);
  const send = async (path,data,method = 'POST') => {
    const result = await app.api(path,{ cookie:app.owner,method,data });
    assert.ok(result.status < 300,path + ' ' + JSON.stringify(result.value));
    return result.value;
  };
  const attach = (target,id,{ name = 'picture.png',raw = png,cookie = app.owner } = {}) => app.api('files?' + new URLSearchParams({ target,id,name }),{ cookie,raw });
  const project = await send('projects',{ name:'Lamp' });
  const part = await send('inventory',{ name:'LED strip',initial:4 });
  const line = await send('bom',{ projectId:project.id,itemId:part.id,required:3 });
  const patch = (path,data) => app.api(path,{ cookie:app.owner,method:'PATCH',data });
  const read = async (kind,id) => (await app.api(kind,{ cookie:app.owner })).value.find(row => row.id === id);
  return { app,send,attach,patch,read,project,part,line };
}

test('parts and needed parts keep a picture',async t => {
  const { send,attach,patch,read,part,line } = await workshop(t);
  for (const [kind,record] of [['inventory',part],['bom',line]]) {
    assert.equal(record.coverFileId,null);
    const file = await attach(kind,record.id);
    assert.equal(file.status,201,JSON.stringify(file.value));
    assert.equal((await patch(kind + '/' + record.id,{ coverFileId:file.value.id,updatedAt:record.updatedAt })).value.coverFileId,file.value.id);
  }
  const picture = (await read('bom',line.id)).coverFileId;
  await send('stock',{ itemId:part.id,bomId:line.id,kind:'reserve',quantity:2 });
  await patch('bom/' + line.id,{ notes:'Warm white' });
  assert.deepEqual([(await read('bom',line.id)).coverFileId,(await read('bom',line.id)).reserved],[picture,2]);
  assert.ok((await read('inventory',part.id)).coverFileId);
  assert.equal((await patch('bom/' + line.id,{ coverFileId:null })).value.coverFileId,null);
});

test('a specification keeps its picture when edited',async t => {
  const { app,send,attach,patch,project } = await workshop(t);
  const path = 'projects/' + project.id + '/requirements';
  const { specId } = await send(path,{ quantity:1,specification:{ name:'Power supply',voltage:'5 V' } });
  const file = (await attach('component_specs',specId)).value;
  assert.equal((await send('component-specs/' + specId + '/picture',{ fileId:file.id })).coverFileId,file.id);
  assert.equal((await patch('component-specs/' + specId,{ name:'Power supply',voltage:'12 V' })).status,200);
  const required = async () => (await app.api(path,{ cookie:app.owner })).value[0];
  assert.deepEqual([(await required()).coverFileId,(await required()).voltage],[file.id,'12 V']);
  assert.equal((await app.api('component-specs',{ cookie:app.owner })).value[0].coverFileId,file.id);
  assert.equal((await send('component-specs/' + specId + '/picture',{ fileId:null })).coverFileId,null);
  assert.equal((await required()).voltage,'12 V');
});

test('a picture must be an image attached to that record',async t => {
  const { app,send,attach,patch,project,part,line } = await workshop(t);
  const { specId } = await send('projects/' + project.id + '/requirements',{ quantity:1,specification:{ name:'Power supply' } });
  const elsewhere = (await attach('projects',project.id)).value;
  const sheet = (await attach('inventory',part.id,{ name:'sheet.pdf',raw:Buffer.from('%PDF-1.7') })).value;
  const old = (await attach('inventory',part.id)).value;
  await send('files/' + old.id + '/trash',{});
  for (const file of [elsewhere,sheet,old]) await refused(patch('inventory/' + part.id,{ coverFileId:file.id }),400,/image/i);
  await refused(patch('bom/' + line.id,{ coverFileId:elsewhere.id }),400,/image/i);
  await refused(app.api('component-specs/' + specId + '/picture',{ cookie:app.owner,data:{ fileId:elsewhere.id } }),400,/image/i);
  await refused(app.api('inventory',{ cookie:app.owner,data:{ name:'New part',coverFileId:elsewhere.id } }),400,/image/i);
  for (const [target,id] of [['bom',line.id],['component_specs',specId]]) await refused(attach(target,id,{ name:'sheet.pdf',raw:Buffer.from('%PDF-1.7') }),400);
  await refused(attach('component_specs',project.id),404);
});

test('friends cannot read or add these pictures',async t => {
  const { app,send,attach,project,part,line } = await workshop(t);
  const friend = await app.signIn('friend');
  const { specId } = await send('projects/' + project.id + '/requirements',{ quantity:1,specification:{ name:'Power supply' } });
  for (const [target,id] of [['inventory',part.id],['bom',line.id],['component_specs',specId]]) {
    const file = (await attach(target,id)).value;
    await refused(attach(target,id,{ cookie:friend }),404);
    await refused(app.api('files?' + new URLSearchParams({ target,id }),{ cookie:friend }),404);
    await refused(app.api('files/' + file.id + '?preview=1',{ cookie:friend }),404);
  }
  await refused(app.api('component-specs/' + specId + '/picture',{ cookie:friend,data:{ fileId:null } }),403);
});

test('pictures stay out of CSV exports',async t => {
  const { app,attach,patch,part } = await workshop(t);
  const file = (await attach('inventory',part.id)).value;
  await patch('inventory/' + part.id,{ coverFileId:file.id });
  for (const kind of ['inventory','bom']) {
    const text = await fetch(app.origin + '/api/csv/' + kind,{ headers:{ Cookie:app.owner,Connection:'close' } }).then(response => response.text());
    assert.ok(!text.includes('coverFileId') && !text.includes(file.id));
  }
});

test('existing attachments and their trash state survive the upgrade',async t => {
  const { app,send,attach,project,part } = await workshop(t);
  const kept = (await attach('projects',project.id,{ name:'plan.pdf',raw:Buffer.from('%PDF-1.7') })).value;
  const newer = (await attach('projects',project.id,{ name:'plan.pdf',raw:Buffer.from('%PDF-1.7 second') })).value;
  const old = (await attach('inventory',part.id)).value;
  await send('files/' + old.id + '/trash',{});
  const list = async (target,id) => (await app.api('files?' + new URLSearchParams({ target,id }),{ cookie:app.owner })).value;
  const before = [await list('projects',project.id),await list('inventory',part.id)];
  assert.deepEqual([newer.version,before[0].length,Boolean(before[1][0].deletedAt)],[2,2,true]);
  await app.restart(() => {
    const db = new DatabaseSync(join(app.root,'makerhub.sqlite'));
    db.exec(withoutAccountSecurity + 'DROP TABLE request_payments; PRAGMA user_version=15');
    db.close();
  });
  assert.equal(app.db.prepare('PRAGMA user_version').get().user_version,20);
  assert.deepEqual([await list('projects',project.id),await list('inventory',part.id)],before);
  const open = await fetch(app.origin + '/api/files/' + kept.id,{ headers:{ Cookie:app.owner,Connection:'close' } });
  assert.equal(await open.text(),'%PDF-1.7');
});
