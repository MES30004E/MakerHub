import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp, createAccount } from '../server/app.mjs';
import { backupWorkspace, restoreWorkspace } from '../server/backup.mjs';
import { costPrint } from '../server/domain.mjs';

const password = 'synthetic-test-password-2026';
async function setup(t, existingRoot) {
  const root = existingRoot ?? mkdtempSync(join(tmpdir(), 'makerhub-test-'));
  if (!existingRoot) t.after(() => rmSync(root, { recursive: true, force: true }));
  let app;
  let origin;
  async function start(seed) {
    app = createApp({ root, origin: origin ?? 'http://127.0.0.1:0' });
    if (seed) {
      for (const [username, role] of [['owner', 'owner'], ['friend', 'friend'], ['other', 'friend']]) {
        createAccount(app.db, username, role, password);
      }
    }
    await app.listen(origin ? Number(new URL(origin).port) : 0);
    origin = app.origin;
  }
  await start(!existingRoot);
  t.after(() => app.close());
  async function api(path, { cookie, method = 'GET', data, raw, type = 'application/json', headers = {} } = {}) {
    const response = await fetch(origin + '/api/' + path, {
      method, headers: { Connection:'close', ...(cookie ? { Cookie: cookie } : {}), ...(method !== 'GET' ? { Origin: origin, 'Content-Type': type } : {}), ...headers },
      body: raw ?? (data === undefined ? undefined : JSON.stringify(data)),
    });
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, value, response };
  }
  async function signIn(username) {
    const result = await api('session', { method: 'POST', data: { username, password } });
    assert.equal(result.status, 200);
    return result.response.headers.getSetCookie()[0].split(';')[0];
  }
  function write(cookie, path, data, method = 'POST') { return api(path, { cookie, data, method }); }
  async function add(cookie, path, data) {
    const result = await write(cookie, path, data);
    assert.equal(result.status, 201, JSON.stringify(result.value));
    return result.value;
  }
  return { root, api, signIn, write, add, get db() { return app.db; }, restart: async () => { await app.close(); await start(false); } };
}

test('project edits, task scheduling and stock survive restart', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner, 'projects', { name: 'Bench light' });
  await app.add(owner, 'tasks', { projectId: p.id, title: 'Fit diffuser', deadline: '2026-12-31', minutes: 45 });
  await app.add(owner, 'inventory', { name: 'LEDs', initial: 8 });
  const edited = await app.write(owner, 'projects/' + p.id, { ...p, name: 'Bench lamp', status: 'In progress' }, 'PATCH');
  assert.equal(edited.status, 200);
  await app.restart();
  assert.equal((await app.api('projects', { cookie: owner })).value[0].name, 'Bench lamp');
  assert.equal((await app.api('inventory', { cookie: owner })).value[0].quantity, 8);
  assert.equal((await app.api('tasks/export', { cookie: owner })).value.tasks[0].projectId, p.id);
});

test('shared stock, BOM shortages and purchase receiving remain consistent on retry', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const one = await app.add(owner, 'projects', { name: 'One' });
  const two = await app.add(owner, 'projects', { name: 'Two' });
  const part = await app.add(owner, 'inventory', { name: 'M3 bolt', initial: 10 });
  const a = await app.add(owner, 'bom', { projectId: one.id, itemId: part.id, required: 7 });
  const b = await app.add(owner, 'bom', { projectId: two.id, itemId: part.id, required: 6 });
  const concurrent = await Promise.all([a, b].map(line => app.write(owner, 'stock', { itemId: part.id, bomId: line.id, kind: 'reserve', quantity: 6 })));
  assert.deepEqual(concurrent.map(x => x.status).sort(), [201, 409]);
  const lines = (await app.api('bom', { cookie: owner })).value;
  assert.equal(lines.find(line => line.id === (concurrent[0].status === 201 ? b.id : a.id)).shortage, concurrent[0].status === 201 ? 2 : 3);
  const purchase = await app.add(owner, 'purchases', { name: 'M3 bolt order', itemId: part.id, bomId: b.id, projectId: two.id, quantity: 4, status: 'Ordered' });
  for (let i = 0; i < 2; i++) assert.equal((await app.write(owner, 'purchases/' + purchase.id + '/receive', {})).status, 200);
  const inventory = (await app.api('inventory', { cookie: owner })).value[0];
  assert.equal(inventory.quantity, 14);
  assert.equal(inventory.reserved, 6);
  assert.equal((await app.api('stock', { cookie: owner })).value.filter(row => row.kind === 'purchase').length, 1);
  assert.equal((await app.write(owner, 'stock', { itemId: part.id, kind: 'adjust', quantity: -20 })).status, 409);
});

test('per-copy print costing returns the assumptions and a rounded order total', () => {
  const result = costPrint({ copies: 2, grams: 50, minutes: 90, ratePerKg: 30, watts: 120, electricityRate: 0.3, consumables: 0.5, wastePercent: 10, handling: 2, source: 'Slicer' });
  assert.deepEqual(result, { filament: 3, electricity: 0.108, consumables: 0.5, waste: 0.35, handling: 2, total: 5.96, source: 'Slicer' });
});

test('requester isolation, clarification and concurrent conversion with private attachments', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const other = await app.signIn('other');
  assert.equal((await app.api('inventory', { cookie: friend })).status, 403);
  assert.equal((await app.api('requests', { cookie: friend })).value.length, 0);
  const req = await app.add(friend, 'requests', { name: 'Gear housing', copies: 2, material: 'PETG', modelUrl: 'https://example.test/model' });
  const attachment = await app.api('files?target=requests&id=' + req.id + '&name=gear.stl', {
    cookie: friend, method: 'POST', type: 'application/octet-stream', raw: 'solid gear\nendsolid gear\n',
  });
  assert.equal(attachment.status, 201);
  const file = 'files/' + attachment.value.id;
  assert.equal((await app.api(file, { cookie: owner })).value, 'solid gear\nendsolid gear\n');
  assert.equal((await app.api(file, { cookie: other })).status, 404);
  assert.equal((await app.api('requests/' + req.id, { cookie: other })).status, 404);
  assert.equal((await app.write(friend, 'requests/' + req.id + '/review', { status: 'Approved' })).status, 403);
  assert.equal((await app.write(owner, 'requests/' + req.id + '/review', { status: 'Awaiting clarification', message: 'Outdoor use?' })).status, 200);
  assert.equal((await app.write(friend, 'requests/' + req.id + '/message', { message: 'Yes' })).status, 201);
  assert.equal((await app.write(owner, 'requests/' + req.id + '/review', { status: 'Quoted', quote: 12 })).status, 200);
  const results = await Promise.all([1, 2].map(() => app.write(owner, 'requests/' + req.id + '/convert', { material: 'PETG' })));
  assert.deepEqual(results.map(result => result.status), [409, 409]);
  assert.equal((await app.write(owner, 'requests/' + req.id + '/review', { status: 'Approved' })).status, 200);
  const approvals = await Promise.all([1, 2].map(() => app.write(owner, 'requests/' + req.id + '/convert', { material: 'PETG' })));
  assert.deepEqual(approvals.map(result => result.status).sort(), [200, 201]);
  assert.equal(approvals[0].value.id, approvals[1].value.id);
  assert.equal((await app.api('prints', { cookie: owner })).value[0].copies, 2);
  assert.equal((await app.api('requests/' + req.id, { cookie: friend })).value.status, 'Queued');
});

test('protected endpoints reject cross-origin writes, unsafe files and invalid model URLs', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  assert.equal((await app.api('projects')).status, 401);
  assert.equal((await app.api('projects', { method: 'POST', cookie: owner, data: { name: 'Cross origin' }, headers: { Origin: 'http://localhost:6014' } })).status, 403);
  assert.equal((await app.write(friend, 'requests', { name: 'Unsafe', modelUrl: 'javascript:alert(1)' })).status, 400);
  const p = await app.add(owner, 'projects', { name: 'One' });
  for (const name of ['../test.stl', 'test.html', 'test.exe']) {
    assert.equal((await app.api('files?target=projects&id=' + p.id + '&name=' + encodeURIComponent(name), { method: 'POST', cookie: owner, type: 'application/octet-stream', raw: 'test' })).status, 400);
  }
});

test('mapped CSV preview flags invalid and duplicate rows, commit rechecks, export is safe', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const data = { kind: 'inventory', csv: 'Part,Qty\n=SUM(1),3\n=SUM(1),4\nBattery,no\n', mapping: { name: 'Part', initial: 'Qty' } };
  const preview = await app.write(owner, 'csv/preview', data);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.value.rows.map(row => Boolean(row.error)), [false, true, true]);
  const committed = await app.write(owner, 'csv/import', { ...data, selected: [0] });
  assert.equal(committed.status, 201);
  assert.equal((await app.write(owner, 'csv/import', { ...data, selected: [0] })).status, 409);
  assert.match((await app.api('csv/inventory', { cookie: owner })).value, /'=SUM/);
  assert.equal((await app.write(owner, 'csv/undo', { id: committed.value.id })).status, 200);
  assert.equal((await app.api('inventory', { cookie: owner })).value.length, 0);
});

test('backup restores database and verified blob bytes to an isolated destination', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner, 'projects', { name: 'Restore me' });
  const f = await app.api('files?target=projects&id=' + p.id + '&name=notes.txt', { method: 'POST', cookie: owner, type: 'application/octet-stream', raw: 'hello' });
  const backup = join(app.root, 'backup');
  const restored = join(app.root, 'isolated');
  backupWorkspace(app.db, app.root, backup);
  restoreWorkspace(backup, restored);
  assert.throws(() => restoreWorkspace(backup, restored), /already exists/);
  const second = await setup(t, restored);
  assert.equal((await second.api('projects', { cookie: owner })).status, 401);
  const newSession = await second.signIn('owner');
  assert.equal((await second.api('projects', { cookie: newSession })).value[0].name, 'Restore me');
  assert.equal((await second.api('files/' + f.value.id, { cookie: newSession })).value, 'hello');
  assert.ok(readFileSync(join(backup, 'manifest.json'), 'utf8').includes(f.value.hash));
});

test('request drafts are private and submitting the same intent twice returns the same request', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const other = await app.signIn('other');
  const input = { name: 'Retryable draft', uploadExpected: true, clientRequestId: 'a3ec6033-55f2-45e3-8ebd-b3d930d07b61' };
  const original = await app.add(friend, 'requests', input);
  const retry = await app.add(friend, 'requests', input);
  assert.equal(retry.id, original.id);
  assert.equal(retry.submittedAt, null);
  assert.equal((await app.write(other, 'requests', input)).status, 409);
  assert.equal((await app.api('requests/' + original.id, { cookie: owner })).status, 404);
  assert.equal((await app.write(friend, 'requests/' + original.id + '/submit', {})).status, 409);
  await app.api('files?target=requests&id=' + original.id + '&name=clip.stl', {
    cookie: friend, method: 'POST', type: 'application/octet-stream', raw: 'solid clip\nendsolid clip\n',
  });
  const submission = await app.write(friend, 'requests/' + original.id + '/submit', {});
  assert.equal(submission.status, 200);
  assert.ok(submission.value.submittedAt);
  assert.equal((await app.api('requests', { cookie: owner })).value.length, 1);
});

test('file versions, hash reuse and recoverable trash are scoped to an attachment target', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner, 'projects', { name: 'Versions' });
  const path = 'files?target=projects&id=' + p.id + '&name=notes.txt';
  const uploadText = raw => app.api(path,{ cookie:owner,method:'POST',type:'application/octet-stream',raw });
  const first = await uploadText('Version one');
  const duplicate = await uploadText('Version one');
  const second = await uploadText('Version two');
  assert.equal(first.status,201);
  assert.equal(duplicate.status,200);
  assert.equal(duplicate.value.id,first.value.id);
  assert.equal(second.value.version,2);
  assert.equal((await app.write(owner,'files/' + first.value.id + '/trash',{})).status,200);
  assert.equal((await app.api('files/' + first.value.id,{ cookie:owner })).status,404);
  assert.equal((await app.write(owner,'files/' + first.value.id + '/restore',{})).status,200);
  assert.equal((await app.api('files/' + first.value.id,{ cookie:owner })).value,'Version one');
});

test('only a project’s own active image attachment can become its cover', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner,'projects',{ name:'With cover' });
  const other = await app.add(owner,'projects',{ name:'Other cover target' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=','base64');
  const file = await app.api('files?target=projects&id=' + p.id + '&name=bench.png',{ cookie:owner,method:'POST',type:'application/octet-stream',raw:png });
  assert.equal(file.status,201);
  assert.equal((await app.write(owner,'projects/' + other.id,{ coverFileId:file.value.id },'PATCH')).status,400);
  const saved = await app.write(owner,'projects/' + p.id,{ coverFileId:file.value.id },'PATCH');
  assert.equal(saved.status,200);
  assert.equal(saved.value.coverFileId,file.value.id);
  const preview = await app.api('files/' + file.value.id + '?preview=1',{ cookie:owner });
  assert.equal(preview.response.headers.get('content-type'),'image/png');
});

test('issuing BOM stock fulfils a requirement and recording a return reopens that quantity', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner,'projects',{ name:'Kit' });
  const item = await app.add(owner,'inventory',{ name:'Screw',initial:6 });
  const bom = await app.add(owner,'bom',{ projectId:p.id,itemId:item.id,required:6 });
  assert.equal((await app.write(owner,'stock',{ itemId:item.id,bomId:bom.id,kind:'consume',quantity:6 })).status,201);
  const issued = (await app.api('bom',{ cookie:owner })).value[0];
  assert.equal(issued.issued,6);
  assert.equal(issued.shortage,0);
  assert.equal((await app.write(owner,'stock',{ itemId:item.id,bomId:bom.id,kind:'return',quantity:2 })).status,201);
  const returned = (await app.api('bom',{ cookie:owner })).value[0];
  assert.equal(returned.issued,4);
  assert.equal(returned.owned,2);
  assert.equal(returned.shortage,0);
});

test('received purchase metadata remains editable without changing the recorded stock receipt', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const item = await app.add(owner,'inventory',{ name:'Part' });
  const purchase = await app.add(owner,'purchases',{ name:'Order',itemId:item.id,quantity:2,status:'Ordered' });
  await app.write(owner,'purchases/' + purchase.id + '/receive',{});
  const result = await app.write(owner,'purchases/' + purchase.id,{ actualSgd:10,warranty:'Invoice recorded' },'PATCH');
  assert.equal(result.status,200);
  assert.equal(result.value.status,'Received');
  assert.equal(result.value.actualSgd,10);
  assert.equal((await app.write(owner,'purchases/' + purchase.id,{ quantity:50 },'PATCH')).status,409);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].quantity,2);
});

test('owner file directory withholds requester draft attachments until submission', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const draft = await app.add(friend,'requests',{ name:'Draft',uploadExpected:true });
  const file = await app.api('files?target=requests&id=' + draft.id + '&name=clip.stl',{ cookie:friend,method:'POST',type:'application/octet-stream',raw:'solid clip\nendsolid clip\n' });
  assert.equal(file.status,201);
  assert.deepEqual((await app.api('files',{ cookie:owner })).value,[]);
  assert.equal((await app.api('files/' + file.value.id,{ cookie:owner })).status,404);
  await app.write(friend,'requests/' + draft.id + '/submit',{});
  assert.equal((await app.api('files',{ cookie:owner })).value[0].id,file.value.id);
});

test('editing a failed print preserves the owner’s later rejection of the request',async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const request = await app.add(friend,'requests',{ name:'Bracket',modelUrl:'https://example.test/bracket' });
  const base = 'requests/' + request.id;
  await app.write(owner,base + '/review',{ status:'Approved' });
  const print = (await app.write(owner,base + '/convert',{})).value;
  const job = 'prints/' + print.id;
  await app.write(owner,job,{ status:'Failed' },'PATCH');
  const review = await app.write(owner,base + '/review',{ status:'Rejected' });
  assert.equal(review.value.status,'Rejected');
  await app.write(owner,job,{ notes:'Bed adhesion issue' },'PATCH');
  assert.equal((await app.api(base,{ cookie:friend })).value.status,'Rejected');
});

test('restore rejects a damaged attachment and leaves no destination to mistake for a valid workspace',async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const p = await app.add(owner,'projects',{ name:'Backup integrity' });
  const file = await app.api('files?target=projects&id=' + p.id + '&name=notes.txt',{ cookie:owner,method:'POST',type:'application/octet-stream',raw:'original contents' });
  const backup = join(app.root,'damaged-backup');
  const destination = join(app.root,'failed-restore');
  backupWorkspace(app.db,app.root,backup);
  writeFileSync(join(backup,'blobs',file.value.hash),'tampered contents');
  assert.throws(() => restoreWorkspace(backup,destination),/integrity verification/);
  assert.equal(existsSync(destination),false);
});
