import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createApp, createAccount } from '../server/app.mjs';
import { backupWorkspace, restoreWorkspace } from '../server/backup.mjs';

const password = 'synthetic-test-password-2026';
const secret = () => randomBytes(32).toString('hex');
const keyFrom = link => new URLSearchParams(new URL(link).hash.split('?')[1]).get('key');

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(),'makerhub-guest-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  let app = createApp({ root,origin:'http://127.0.0.1:0' });
  for (const [username,role] of [['owner','owner'],['friend','friend'],['guest','friend']]) createAccount(app.db,username,role,password);
  await app.listen(0);
  const origin = app.origin;
  t.after(() => app.close());
  async function api(path,{ cookie,key,data,raw,method = data || raw ? 'POST' : 'GET',headers = {} } = {}) {
    const response = await fetch(origin + '/api/' + path,{
      method,headers:{ Connection:'close',...(cookie && { Cookie:cookie }),...(key && { 'X-Guest-Key':key }),
        ...(method !== 'GET' && { Origin:origin,'Content-Type':raw ? 'application/octet-stream' : 'application/json' }),...headers },
      body:raw ?? (data && JSON.stringify(data)),
    });
    return { status:response.status,value:await response.json(),response };
  }
  async function signIn(username) {
    const result = await api('session',{ data:{ username,password } });
    assert.equal(result.status,200);
    return result.response.headers.getSetCookie()[0].split(';')[0];
  }
  const owner = await signIn('owner');
  async function link(workshop = 'personal') {
    const result = await api('workspaces/' + workshop + '/guest-link',{ cookie:owner,data:{ enabled:true } });
    assert.equal(result.status,200,JSON.stringify(result.value));
    return keyFrom(result.value.link);
  }
  return { root,api,signIn,owner,link,get db() { return app.db; },
    async restart() { await app.close();app = createApp({ root,origin });await app.listen(Number(new URL(origin).port)); } };
}

const form = extra => ({
  guestName:'Sam',contact:'sam@example.test',name:'Desk hook',modelUrl:'https://example.test/hook',copies:2,material:'PETG',
  budget:15,clientRequestId:randomUUID(),trackingKey:secret(),...extra,
});

test('a guest submits, follows and answers a request without an account', async t => {
  const app = await setup(t);
  const key = await app.link();
  assert.equal((await app.api('guest/form',{ key })).value.workshop,'Personal workshop');
  const members = (await app.api('workspaces/personal/members',{ cookie:app.owner })).value.map(member => member.username);
  assert.deepEqual(members,['friend','guest','owner']);
  const input = form();
  const sent = await Promise.all([1,2].map(() => app.api('guest/requests',{ key,data:input })));
  assert.deepEqual(sent.map(result => result.status),[201,201]);
  assert.equal(sent[0].value.id,sent[1].value.id);
  const listed = (await app.api('requests',{ cookie:app.owner })).value;
  assert.equal(listed.length,1);
  assert.deepEqual([listed[0].guest,listed[0].requester,listed[0].contact,listed[0].budget,listed[0].status],
    [true,'Sam','sam@example.test',15,'Submitted']);

  const track = input.trackingKey;
  const review = data => app.api('requests/' + input.clientRequestId + '/review',{ cookie:app.owner,data });
  assert.equal((await review({ status:'Awaiting clarification',message:'Which side?' })).status,200);
  const seen = (await app.api('guest/request',{ key:track })).value;
  assert.equal(seen.messages[0].message,'Which side?');
  assert.equal((await app.api('guest/message',{ key:track,data:{ message:'Left' } })).status,201);
  assert.equal((await review({ status:'Quoted',quote:12 })).status,200);
  await app.restart();
  const quoted = (await app.api('guest/request',{ key:track })).value;
  assert.deepEqual([quoted.quote,quoted.status,quoted.messages.length],[12,'Quoted',2]);
  assert.equal((await review({ status:'Approved' })).status,200);
  const print = await app.api('requests/' + input.clientRequestId + '/convert',{ cookie:app.owner,data:{ material:'PETG' } });
  assert.equal(print.status,201);
  assert.equal((await app.api('guest/cancel',{ key:track,data:{} })).status,409);
});

test('guest keys reach one request and nothing else', async t => {
  const app = await setup(t);
  const key = await app.link();
  const first = form(),second = form({ name:'Private bracket',guestName:'Alex' });
  for (const data of [first,second]) assert.equal((await app.api('guest/requests',{ key,data })).status,201);
  const own = (await app.api('guest/request',{ key:first.trackingKey })).value;
  assert.equal(own.name,'Desk hook');
  assert.ok(!JSON.stringify(own).includes('Alex'));
  for (const [path,options] of [
    ['guest/request',{ key }],['guest/request',{ key:secret() }],['guest/request',{ key:'nonsense' }],['guest/request',{}],
    ['guest/request?workspace=' + randomUUID(),{ key:first.trackingKey }],
    ['guest/requests',{ key:first.trackingKey,data:form() }],['guest/form',{ key:first.trackingKey }],
    ['guest/review',{ key:first.trackingKey,data:{ status:'Approved' } }],['guest/convert',{ key:first.trackingKey,data:{} }],
  ]) assert.equal((await app.api(path,options)).status,404,path);
  for (const path of ['requests','inventory','prints','files','requests/' + first.clientRequestId]) {
    assert.equal((await app.api(path,{ key:first.trackingKey })).status,401,path);
  }
  for (const username of ['friend','guest']) {
    const cookie = await app.signIn(username);
    assert.equal((await app.api('requests',{ cookie })).value.length,0);
    assert.equal((await app.api('requests/' + first.clientRequestId,{ cookie })).status,404);
    assert.equal((await app.api('workspaces/personal/guest-link',{ cookie,data:{ enabled:true } })).status,403);
    assert.equal((await app.api('workspaces/personal/guest-link',{ cookie })).status,403);
  }
  assert.equal((await app.api('guest/requests',{ key,data:form(),headers:{ Origin:'http://localhost:6014' } })).status,403);
  const reused = await app.api('guest/requests',{ key,data:{ ...form(),trackingKey:first.trackingKey } });
  assert.equal(reused.status,409);
  const altered = await app.api('guest/requests',{ key,data:{ ...first,trackingKey:secret() } });
  assert.equal(altered.status,409);
  const stored = app.db.prepare('SELECT digest FROM guest_requests').all();
  assert.ok(stored.every(row => ![first.trackingKey,second.trackingKey].includes(row.digest)));
});

test('replacing or turning off the request link stops new requests and keeps tracking', async t => {
  const app = await setup(t);
  assert.equal((await app.api('workspaces/personal/guest-link',{ cookie:app.owner })).value.link,null);
  const old = await app.link();
  const input = form();
  assert.equal((await app.api('guest/requests',{ key:old,data:input })).status,201);
  const current = await app.link();
  assert.notEqual(old,current);
  assert.equal(keyFrom((await app.api('workspaces/personal/guest-link',{ cookie:app.owner })).value.link),current);
  assert.equal((await app.api('guest/requests',{ key:old,data:form() })).status,404);
  assert.equal((await app.api('workspaces/personal/guest-link',{ cookie:app.owner,data:{ enabled:false } })).value.link,null);
  assert.equal((await app.api('guest/form',{ key:current })).status,404);
  assert.equal((await app.api('guest/request',{ key:input.trackingKey })).status,200);

  const path = 'requests/' + input.clientRequestId + '/guest-link';
  assert.equal((await app.api(path,{ cookie:await app.signIn('friend'),data:{} })).status,403);
  const fresh = keyFrom((await app.api(path,{ cookie:app.owner,data:{} })).value.link);
  assert.equal((await app.api('guest/request',{ key:input.trackingKey })).status,404);
  assert.equal((await app.api('guest/request',{ key:fresh })).value.id,input.clientRequestId);
});

test('guest model files stay as a private draft until submitted and are limited', async t => {
  const app = await setup(t);
  const key = await app.link();
  assert.equal((await app.api('guest/requests',{ key,data:form({ modelUrl:'' }) })).status,400);
  const input = form({ modelUrl:'',uploadExpected:true });
  const track = input.trackingKey;
  assert.equal((await app.api('guest/requests',{ key,data:input })).value.status,'Draft');
  assert.equal((await app.api('requests',{ cookie:app.owner })).value.length,0);
  assert.equal((await app.api('guest/submit',{ key:track,data:{} })).status,409);
  const upload = (name,raw) => app.api('guest/files?name=' + name,{ key:track,raw });
  assert.equal((await app.api('guest/files?name=a.stl',{ key:secret(),raw:'solid a\nendsolid a\n' })).status,404);
  assert.equal((await upload('page.html','<p>hello</p>')).status,400);
  assert.equal((await upload('hook.stl','not a model')).status,400);
  for (const name of ['a.stl','b.stl','c.stl']) assert.equal((await upload(name,'solid ' + name + '\nendsolid\n')).status,201);
  assert.equal((await upload('d.stl','solid d\nendsolid\n')).status,409);
  assert.equal((await upload('a.stl','solid a.stl\nendsolid\n')).status,200);
  assert.equal((await app.api('guest/submit',{ key:track,data:{} })).value.status,'Submitted');
  assert.deepEqual((await app.api('guest/request',{ key:track })).value.files.map(file => file.name).sort(),['a.stl','b.stl','c.stl']);
  const files = await app.api('files?target=requests&id=' + input.clientRequestId,{ cookie:app.owner });
  assert.equal(files.value.length,3);
  assert.equal((await app.api('guest/cancel',{ key:track,data:{} })).value.status,'Cancelled');
  assert.equal((await upload('e.stl','solid e\nendsolid\n')).status,409);
});

test('guest submissions are limited per minute and per day', async t => {
  const app = await setup(t);
  const key = await app.link();
  const results = [];
  for (let index = 0;index < 7;index += 1) results.push((await app.api('guest/requests',{ key,data:form() })).status);
  assert.deepEqual(results,[201,201,201,201,201,201,429]);
  const row = app.db.prepare('SELECT * FROM requests LIMIT 1').get();
  const add = app.db.prepare('INSERT INTO requests (id,account_id,data,status,created_at,updated_at,submitted_at) VALUES (?,?,?,?,?,?,?)');
  const guest = app.db.prepare('INSERT INTO guest_requests VALUES (?,?,?,?)');
  for (let index = 0;index < 24;index += 1) {
    const id = randomUUID();
    add.run(id,row.account_id,row.data,'Submitted',row.created_at,row.updated_at,row.submitted_at);
    guest.run(id,randomBytes(32).toString('hex'),'Sam','');
  }
  await app.restart();
  const full = await app.api('guest/requests',{ key,data:form() });
  assert.equal(full.status,429);
  assert.match(full.value.error,/tomorrow/);
});

test('guest messages are limited per minute',async t => {
  const app = await setup(t);
  const input = form();
  assert.equal((await app.api('guest/requests',{ key:await app.link(),data:input })).status,201);
  const results = [];
  for (let index = 0;index < 11;index += 1) results.push((await app.api('guest/message',{ key:input.trackingKey,data:{ message:'Hello' } })).status);
  assert.deepEqual(results,[...Array(10).fill(201),429]);
});

test('guest requests stay in their own workspace and survive a backup', async t => {
  const app = await setup(t);
  const workshop = (await app.api('workspaces',{ cookie:app.owner,data:{ name:'Prop shop' } })).value;
  const key = await app.link(workshop.id);
  const input = form();
  const sent = await app.api('guest/requests',{ key,data:input });
  assert.equal(sent.status,201);
  assert.equal(sent.value.workspace,workshop.id);
  assert.equal((await app.api('requests',{ cookie:app.owner })).value.length,0);
  assert.equal((await app.api('requests?workspace=' + workshop.id,{ cookie:app.owner })).value[0].requester,'Sam');
  const path = 'guest/request?workspace=' + workshop.id;
  assert.equal((await app.api(path,{ key:input.trackingKey })).status,200);
  assert.equal((await app.api('guest/request',{ key:input.trackingKey })).status,404);
  const backup = join(app.root,'..',randomUUID()),restored = join(app.root,'..',randomUUID());
  t.after(() => { for (const directory of [backup,restored]) rmSync(directory,{ recursive:true,force:true }); });
  backupWorkspace(app.db,app.root,backup);
  restoreWorkspace(backup,restored);
  const copy = createApp({ root:restored,origin:'http://127.0.0.1:0' });
  t.after(() => copy.close());
  await copy.listen(0);
  const response = await fetch(copy.origin + '/api/' + path,{ headers:{ 'X-Guest-Key':input.trackingKey,Connection:'close' } });
  assert.equal(response.status,200);
  await app.api('workspaces/' + workshop.id,{ cookie:app.owner,method:'PATCH',data:{ archived:true } });
  assert.equal((await app.api('guest/form',{ key })).status,404);
  assert.equal((await app.api(path,{ key:input.trackingKey })).status,404);
});
