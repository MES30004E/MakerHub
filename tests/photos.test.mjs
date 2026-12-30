import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createApp } from '../server/app.mjs';
import { backupWorkspace, restoreWorkspace } from '../server/backup.mjs';
import { cleanJpeg } from '../server/photos.mjs';
import { password, secret, setup } from './fixtures/workshop.mjs';

const segment = (marker,data) => {
  const head = Buffer.from([0xff,marker,0,0]);
  head.writeUInt16BE(data.length + 2,2);
  return Buffer.concat([head,data]);
};
const start = Buffer.from([0xff,0xd8]),end = Buffer.from([0xff,0xd9]);
const jfif = segment(0xe0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1'));
const frame = (width,height,marker = 0xc0) => {
  const data = Buffer.from([8,0,0,0,0,1,1,0x11,0]);
  data.writeUInt16BE(height,1);data.writeUInt16BE(width,3);
  return segment(marker,data);
};
// A stuffed 0xff and a restart marker belong to the picture data and must not end it.
const scan = seed => Buffer.concat([segment(0xda,Buffer.from([1,1,0,0,63,0])),Buffer.from([seed,0xff,0,0x34,0xff,0xd0,0x56])]);
const jpeg = ({ width = 40,height = 30,seed = 1,tail = '' } = {}) => Buffer.concat([start,jfif,
  segment(0xe1,Buffer.from('Exif\0\0GPS-MARKER')),segment(0xed,Buffer.from('Photoshop GPS-MARKER')),segment(0xfe,Buffer.from('GPS-MARKER comment')),
  frame(width,height),scan(seed),end,Buffer.from(tail)]);
const refused = async (call,status,pattern) => {
  const result = await call;
  assert.equal(result.status,status,JSON.stringify(result.value));
  if (pattern) assert.match(result.value.error,pattern);
};

async function finished(t,status = 'Completed') {
  const app = await setup(t);
  const friend = await app.signIn('friend');
  const { id } = (await app.api('requests',{ cookie:friend,data:{ name:'Desk hook',modelUrl:'https://example.test/hook' } })).value;
  async function approve(id,to) {
    await app.api('requests/' + id + '/review',{ cookie:app.owner,data:{ status:'Approved' } });
    if (to === 'Approved') return;
    const print = (await app.api('requests/' + id + '/convert',{ cookie:app.owner,data:{} })).value;
    await app.api('prints/' + print.id,{ cookie:app.owner,method:'PATCH',data:{ status:to } });
  }
  await approve(id,status);
  const list = (id,cookie) => app.api('files?target=photos&id=' + id,{ cookie });
  const share = (id,raw = jpeg(),{ cookie = app.owner,name = 'photo.jpg' } = {}) =>
    app.api('files?' + new URLSearchParams({ target:'photos',id,name }),{ cookie,raw });
  async function image(path,headers) {
    const response = await fetch(app.origin + '/api/' + path,{ headers:{ Connection:'close',...headers } });
    return { status:response.status,type:response.headers.get('content-type'),bytes:Buffer.from(await response.arrayBuffer()) };
  }
  return { app,friend,id,approve,list,share,image };
}

test('a shared photo loses its metadata',async t => {
  const { app,id,share,image } = await finished(t);
  const { status,value } = await share(id,jpeg({ tail:'GPS-MARKER after the end' }));
  assert.equal(status,201);
  const stored = readFileSync(join(app.root,'blobs',value.hash));
  assert.ok(!stored.includes('GPS-MARKER'));
  assert.ok(stored.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) && stored.subarray(-2).equals(end));
  assert.ok(stored.equals(Buffer.concat([start,jfif,frame(40,30),scan(1),end])));
  const seen = await image('files/' + value.id + '?preview=1',{ Cookie:app.owner });
  assert.deepEqual([seen.status,seen.type,seen.bytes.equals(stored)],[200,'image/jpeg',true]);
});

test('a progressive photo keeps every scan',() => {
  const tables = segment(0xc4,Buffer.from([0,1,2,3]));
  const picture = Buffer.concat([start,jfif,frame(40,30,0xc2),scan(1),tables,scan(2),end]);
  assert.ok(cleanJpeg(picture).equals(picture));
});

test('only the owner shares photos and only on a finished print',async t => {
  const { app,friend,id,share } = await finished(t,'Approved');
  await refused(share(id),409,/finished/i);
  await refused(share(id,jpeg(),{ cookie:friend }),403);
  const print = (await app.api('requests/' + id + '/convert',{ cookie:app.owner,data:{} })).value;
  await app.api('prints/' + print.id,{ cookie:app.owner,method:'PATCH',data:{ status:'Completed' } });
  await refused(share(id,jpeg(),{ cookie:friend }),403);
  const shared = await share(id);
  assert.equal(shared.status,201);
  await refused(app.api('files/' + shared.value.id + '/trash',{ cookie:friend,data:{} }),403);
  await app.api('requests/' + id + '/review',{ cookie:app.owner,data:{ status:'Collected' } });
  assert.equal((await share(id,jpeg({ seed:2 }))).status,201);
});

async function guestRequest(app,approve) {
  const key = secret(),id = randomUUID();
  await app.api('guest/requests',{ key:await app.link(),data:{ guestName:'Sam',name:'Hook',modelUrl:'https://example.test/hook',trackingKey:key,clientRequestId:id } });
  if (approve) await approve(id,'Completed');
  return { id,key };
}

test('a friend and a guest see only their own photos',async t => {
  const { app,friend,id,share,list,image,approve } = await finished(t);
  const other = await app.signIn('guest');
  const guest = await guestRequest(app,approve),stranger = await guestRequest(app,approve);
  const mine = (await share(id)).value,theirs = (await share(guest.id,jpeg({ seed:2 }))).value;
  assert.deepEqual((await list(id,friend)).value.map(file => file.id),[mine.id]);
  assert.equal((await image('files/' + mine.id + '?preview=1',{ Cookie:friend })).status,200);
  await refused(list(id,other),404);
  for (const path of ['files/' + mine.id + '?preview=1','files/' + theirs.id + '?preview=1']) assert.equal((await image(path,{ Cookie:other })).status,404);
  const seen = (await app.api('guest/request',{ key:guest.key })).value;
  assert.deepEqual(seen.photos,[{ id:theirs.id,name:'photo.jpg',size:theirs.size }]);
  assert.deepEqual(seen.files,[]);
  const open = await image('guest/photo?id=' + theirs.id,{ 'X-Guest-Key':guest.key });
  assert.deepEqual([open.status,open.type,open.bytes.length],[200,'image/jpeg',theirs.size]);
  assert.equal((await image('guest/photo?id=' + mine.id,{ 'X-Guest-Key':guest.key })).status,404);
  assert.equal((await image('guest/photo?id=' + theirs.id,{ 'X-Guest-Key':stranger.key })).status,404);
  assert.equal((await image('guest/photo?id=' + theirs.id,{})).status,404);
  assert.equal((await image('guest/photo?id=nothing',{ 'X-Guest-Key':guest.key })).status,400);
});

test('the guest photo address serves shared photos only',async t => {
  const { app,image } = await finished(t);
  const guest = await guestRequest(app);
  const model = await app.api('guest/files?name=hook.stl',{ key:guest.key,raw:Buffer.from('solid hook') });
  assert.equal(model.status,201);
  assert.equal((await image('guest/photo?id=' + model.value.id,{ 'X-Guest-Key':guest.key })).status,404);
});

test('an unshared photo disappears for the friend and can be restored',async t => {
  const { app,friend,id,share,list,image } = await finished(t);
  const { value } = await share(id);
  const see = () => image('files/' + value.id + '?preview=1',{ Cookie:friend });
  await app.api('files/' + value.id + '/trash',{ cookie:app.owner,data:{} });
  assert.deepEqual((await list(id,friend)).value,[]);
  assert.equal((await see()).status,404);
  await app.api('files/' + value.id + '/restore',{ cookie:app.owner,data:{} });
  assert.equal((await see()).status,200);
});

test('photo limits do not affect guest model files',async t => {
  const { app,approve,share } = await finished(t);
  const guest = await guestRequest(app);
  const model = name => app.api('guest/files?name=' + name,{ key:guest.key,raw:Buffer.from('solid ' + name) });
  assert.equal((await model('one.stl')).status,201);
  assert.equal((await model('two.stl')).status,201);
  await approve(guest.id,'Completed');
  const photos = [];
  for (let seed = 0;seed < 10;seed += 1) photos.push((await share(guest.id,jpeg({ seed }))).value);
  assert.equal(new Set(photos.map(photo => photo.id)).size,10);
  await refused(share(guest.id,jpeg({ seed:11 })),409,/ten/i);
  assert.equal((await share(guest.id,jpeg({ seed:0 }))).status,200);
  await app.api('files/' + photos[0].id + '/trash',{ cookie:app.owner,data:{} });
  assert.equal((await share(guest.id,jpeg({ seed:11 }))).status,201);
  await refused(app.api('files/' + photos[0].id + '/restore',{ cookie:app.owner,data:{} }),409,/ten/i);
  const seen = (await app.api('guest/request',{ key:guest.key })).value;
  assert.deepEqual([seen.photos.length,seen.files.length],[10,2]);
});

test('broken and oversized images are refused',async t => {
  const { id,share } = await finished(t);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(40)]);
  const whole = jpeg();
  for (const bytes of [png,whole.subarray(0,-2),whole.subarray(0,30),whole.subarray(0,3),jpeg({ width:2001 }),jpeg({ height:2001 }),jpeg({ width:0 }),
    Buffer.concat([start,jfif,end]),Buffer.concat([start,jfif,scan(1),end])]) await refused(share(id,bytes),400);
  await refused(share(id,png,{ name:'photo.png' }),400);
  assert.equal((await share(id,jpeg({ width:2000,height:2000 }))).status,201);
});

test('photos survive backup and restore',async t => {
  const { app,id,share,image } = await finished(t);
  const { value } = await share(id);
  const before = await image('files/' + value.id + '?preview=1',{ Cookie:app.owner });
  const parent = mkdtempSync(join(tmpdir(),'makerhub-photos-'));
  t.after(() => rmSync(parent,{ recursive:true,force:true }));
  backupWorkspace(app.db,app.root,join(parent,'backup'));
  restoreWorkspace(join(parent,'backup'),join(parent,'restored'));
  const restored = createApp({ root:join(parent,'restored'),origin:'http://127.0.0.1:0' });
  await restored.listen(0);
  t.after(() => restored.close());
  // Backups leave out sign-in sessions, so sign in to the copy.
  const session = await fetch(restored.origin + '/api/session',{ method:'POST',headers:{ Origin:restored.origin,'Content-Type':'application/json',Connection:'close' },
    body:JSON.stringify({ username:'owner',password }) });
  const Cookie = session.headers.getSetCookie()[0].split(';')[0];
  const response = await fetch(restored.origin + '/api/files/' + value.id + '?preview=1',{ headers:{ Cookie,Connection:'close' } });
  assert.equal(response.status,200);
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(before.bytes));
});
