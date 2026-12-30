import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import Papa from 'papaparse';
import { createApp, createAccount } from '../server/app.mjs';
import { backupWorkspace, restoreWorkspace } from '../server/backup.mjs';
import { costPrint } from '../server/domain.mjs';
import { saveRecord, changeStock } from '../server/workspace.mjs';
import { authFixture } from './fixtures/auth/supabase.mjs';

const password = 'synthetic-test-password-2026';
async function setup(t, existingRoot, options = {}) {
  const root = existingRoot ?? mkdtempSync(join(tmpdir(), 'makerhub-test-'));
  if (!existingRoot) t.after(() => rmSync(root, { recursive: true, force: true }));
  let app;
  let origin;
  async function start(seed) {
    app = createApp({ root, origin: origin ?? 'http://127.0.0.1:0', ...options });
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
  assert.equal((await app.write(owner, 'requests/' + req.id + '/quote', { previousVersion: 0, base: 'fixed', price: 12 })).status, 200);
  const results = await Promise.all([1, 2].map(() => app.write(owner, 'requests/' + req.id + '/convert', { material: 'PETG' })));
  assert.deepEqual(results.map(result => result.status), [409, 409]);
  assert.equal((await app.write(friend, 'requests/' + req.id + '/accept', { version: 1 })).status, 200);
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

test('workspace membership fences projects, stock, CSV and files, including after revocation', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const other = await app.signIn('other');
  const personal = (await app.api('workspaces', { cookie: owner })).value;
  assert.deepEqual(personal.map(workshop => [workshop.id, workshop.name, workshop.role]), [
    ['personal', 'Personal workshop', 'owner'],
  ]);
  const privateWorkshop = await app.add(owner, 'workspaces', { name: 'Workshop B' });
  const scoped = path => path + (path.includes('?') ? '&' : '?') + 'workspace=' + privateWorkshop.id;
  const p = await app.add(owner, scoped('projects'), { name: 'Private archive' });
  const part = await app.add(owner, scoped('inventory'), { name: 'Switch', initial: 20 });
  await app.add(owner, scoped('bom'), { projectId: p.id, itemId: part.id, required: 3 });
  await app.add(owner, scoped('purchases'), { name: 'Switch supplier', itemId: part.id });
  await app.add(owner, scoped('prints'), { name: 'Switch enclosure', projectId: p.id });
  const file = await app.api(scoped('files?target=projects&id=' + p.id + '&name=switch.stl'), {
    cookie: owner, type: 'application/octet-stream', method: 'POST', raw: 'solid switch\nendsolid switch\n',
  });
  assert.equal(file.status, 201);
  const filePath = 'files/' + file.value.id;
  assert.equal((await app.api(filePath, { cookie: owner })).status, 404);
  assert.equal((await app.api(scoped(filePath), { cookie: owner })).status, 200);
  assert.equal((await app.api(scoped(filePath), { cookie: other })).status, 404);
  assert.equal((await app.api(scoped('csv/projects'), { cookie: friend })).status, 404);
  for (const list of ['projects','inventory','bom','purchases','prints','files']) {
    assert.equal((await app.api(list, { cookie: owner })).value.length, 0);
    assert.equal((await app.api(scoped(list), { cookie: owner })).value.length, 1);
  }
  assert.equal((await app.write(owner, 'stock', { itemId:part.id, kind:'adjust', quantity:1 })).status, 404);
  assert.equal((await app.write(friend, 'workspaces', { name: 'Unapproved workshop' })).status, 403);
  const memberPath = 'workspaces/' + privateWorkshop.id + '/members';
  assert.equal((await app.write(owner, memberPath, { username:'friend', role:'friend' })).status, 200);
  assert.equal((await app.api(scoped('inventory'), { cookie: friend })).status, 403);
  const request = await app.add(friend, scoped('requests'), { name:'Fixture request', modelUrl:'https://example.test/fixture' });
  assert.equal((await app.api('requests/' + request.id, { cookie: friend })).status, 404);
  assert.equal((await app.api(scoped('requests/' + request.id), { cookie: friend })).status, 200);
  assert.equal((await app.write(owner, memberPath, { username:'friend', role:null })).status, 200);
  assert.equal((await app.api(scoped('requests/' + request.id), { cookie: friend })).status, 404);
  await app.restart();
  assert.equal((await app.api(scoped('projects'), { cookie: owner })).value[0].id, p.id);
  await app.write(owner, 'workspaces/' + privateWorkshop.id, { name:'Workshop B archive', archived:true }, 'PATCH');
  assert.equal((await app.api(scoped('projects'), { cookie: owner })).status, 404);
  await app.write(owner, 'workspaces/' + privateWorkshop.id, { archived:false }, 'PATCH');
  assert.equal((await app.api(scoped('projects'), { cookie: owner })).value[0].id, p.id);
});

test('backup restores workshop catalogue, membership and separate snapshots', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const workshop = await app.add(owner, 'workspaces', { name: 'Storage fixture' });
  await app.write(owner, 'workspaces/' + workshop.id + '/members', { username:'friend', role:'friend' });
  const project = await app.add(owner, 'projects?workspace=' + workshop.id, { name: 'Enclosure' });
  const upload = await app.api('files?workspace=' + workshop.id + '&target=projects&id=' + project.id + '&name=part.stl', {
    cookie: owner, method:'POST', type:'application/octet-stream', raw:'solid part\nendsolid part\n',
  });
  assert.equal(upload.status, 201);
  const backup = join(app.root, 'backup'), restored = join(app.root, 'restored');
  backupWorkspace(app.db, app.root, backup);
  restoreWorkspace(backup, restored);
  const restoredApp = await setup(t, restored);
  const restoredOwner = await restoredApp.signIn('owner');
  const restoredFriend = await restoredApp.signIn('friend');
  assert.equal((await restoredApp.api('projects?workspace=' + workshop.id,{ cookie:restoredOwner })).value[0].id,project.id);
  assert.equal((await restoredApp.api('files/' + upload.value.id + '?workspace=' + workshop.id,{ cookie:restoredOwner })).value,'solid part\nendsolid part\n');
  assert.equal((await restoredApp.api('files/' + upload.value.id + '?workspace=' + workshop.id,{ cookie:restoredFriend })).status,404);
  assert.equal((await restoredApp.api('requests?workspace=' + workshop.id,{ cookie:restoredFriend })).status,200);
});

test('migration keeps a phase-one stock reservation, records and requester identity in Personal workshop', async t => {
  const root = mkdtempSync(join(tmpdir(),'makerhub-phase-one-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  const legacy = new DatabaseSync(join(root,'makerhub.sqlite'));
  let project, part;
  const legacyFile = randomUUID();
  const helloHash = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
  try {
    for (const name of ['001_workspace.sql','002_request_submission.sql','003_bom_stock_index.sql']) {
      legacy.exec(readFileSync(new URL('../server/migrations/' + name,import.meta.url),'utf8'));
    }
    legacy.exec('PRAGMA user_version=3');
    createAccount(legacy,'owner','owner',password);
    createAccount(legacy,'friend','friend',password);
    project = saveRecord(legacy,'projects',{ name:'Legacy enclosure' });
    mkdirSync(join(root,'blobs'));
    writeFileSync(join(root,'blobs',helloHash),'hello');
    legacy.prepare("INSERT INTO files VALUES (?,'projects',?,'legacy.txt',?,5,2,NULL,?)")
      .run(legacyFile,project.id,helloHash,'2026-12-01T00:00:00.000Z');
    part = saveRecord(legacy,'inventory',{ name:'Legacy shell', initial:11 });
    // Written directly: the current BOM view reads tables this old schema lacks.
    const bom = { id:randomUUID() };
    legacy.prepare('INSERT INTO bom (id,project_id,item_id,required,data,updated_at) VALUES (?,?,?,?,?,?)')
      .run(bom.id,project.id,part.id,7,JSON.stringify({ projectId:project.id,itemId:part.id,required:7,usage:'Consumable',alternativeId:null,notes:'' }),'2026-12-01T00:00:00.000Z');
    changeStock(legacy,{ itemId:part.id,bomId:bom.id,kind:'reserve',quantity:7 });
    legacy.prepare("INSERT INTO requests (id,account_id,data,status,created_at,updated_at,submitted_at) VALUES (?,(SELECT id FROM accounts WHERE username='friend'),?,'Submitted',?,?,?)")
      .run(randomUUID(),JSON.stringify({ name:'Old request', copies:1 }),'2026-12-01','2026-12-01','2026-12-01');
  } finally { legacy.close(); }
  const app = await setup(t,root);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  assert.equal((await app.api('projects?workspace=personal',{ cookie:owner })).value[0].id,project.id);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].id,part.id);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].available,4);
  assert.equal((await app.api('bom',{ cookie:owner })).value[0].reserved,7);
  assert.equal((await app.api('requests',{ cookie:friend })).value[0].name,'Old request');
  assert.equal((await app.api('files/'+legacyFile,{ cookie:owner })).value,'hello');
  assert.equal((await app.api('files?target=projects&id='+project.id,{ cookie:owner })).value[0].version,2);
});

test('project context keeps reusable requirements independent of BOM products with scoped links', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner'), friend = await app.signIn('friend');
  const first = await app.add(owner,'projects',{ name:'Alarm housing', designDecisions:'Use removable front plate' });
  const second = await app.add(owner,'projects',{ name:'Control face', subassemblyOf:first.id });
  const item = await app.add(owner,'inventory',{ name:'SW-12A', initial:4 });
  const bom = await app.add(owner,'bom',{ projectId:first.id,itemId:item.id,required:2 });
  const path = 'projects/' + first.id + '/requirements';
  const linked = await app.write(owner,path,{ quantity:2,bomId:bom.id,specification:{ name:'12 mm normally-open switch', dimensions:'12 mm', connector:'Two pins' } });
  assert.equal(linked.status,200);
  const specId = linked.value.specId;
  const secondPath = 'projects/' + second.id + '/requirements';
  assert.equal((await app.write(owner,secondPath,{ specId, quantity:2,bomId:bom.id })).status,400);
  assert.equal((await app.write(owner,secondPath,{ specId, quantity:1 })).status,200);
  assert.equal((await app.api(secondPath,{ cookie:owner })).value[0].bomId,null);
  assert.equal((await app.write(owner,'projects/' + first.id,{ subassemblyOf:second.id },'PATCH')).status,409);
  assert.equal((await app.write(owner,'bom/' + bom.id,{ required:3 },'PATCH')).status,409);
  const updated = await app.write(owner,'component-specs/' + specId,{ name:'Momentary switch',dimensions:'12 mm',connector:'Two pins' },'PATCH');
  assert.equal(updated.status,200);
  assert.equal((await app.api(path,{ cookie:owner })).value[0].name,'Momentary switch');
  assert.equal((await app.api(path,{ cookie:friend })).status,403);
  assert.equal((await app.api(path + '?spec=' + specId,{ cookie:owner,method:'DELETE' })).status,200);
  assert.equal((await app.api(path,{ cookie:owner })).value.length,0);
  assert.equal((await app.api(secondPath,{ cookie:owner })).value[0].specId,specId);
  assert.equal((await app.api('bom',{ cookie:owner })).value[0].itemId,item.id);
});

test('choosing a part fills a requirement once and never changes an existing BOM quantity', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner'), friend = await app.signIn('friend');
  const project = await app.add(owner,'projects',{ name:'Fixture lamp' });
  const other = await app.add(owner,'projects',{ name:'Other lamp' });
  const part = await app.add(owner,'inventory',{ name:'Fixture switch',initial:1 });
  const spare = await app.add(owner,'inventory',{ name:'Fixture spare' });
  const path = 'projects/' + project.id + '/requirements';
  const need = async (name,quantity) => (await app.write(owner,path,{ quantity,specification:{ name } })).value.specId;
  const specId = await need('Switch',3);
  const choice = { specId,itemId:part.id,quantity:3 };
  const lines = async () => (await app.api('bom',{ cookie:owner })).value;

  assert.equal((await app.write(friend,path,choice)).status,403);
  assert.equal((await app.write(owner,path,{ ...choice,quantity:2 })).status,409);
  assert.equal((await app.write(owner,path,{ ...choice,itemId:randomUUID() })).status,404);
  assert.equal((await app.write(owner,'projects/' + other.id + '/requirements',choice)).status,404);
  assert.equal((await lines()).length,0);

  const attempts = await Promise.all([1,2].map(() => app.write(owner,path,choice)));
  assert.deepEqual(attempts.map(result => result.status),[200,200]);
  assert.equal(attempts[0].value.bomId,attempts[1].value.bomId);
  const [line] = await lines();
  assert.equal((await lines()).length,1);
  assert.deepEqual([line.id,line.itemId,line.required,line.reserved,line.shortage],[attempts[0].value.bomId,part.id,3,0,2]);
  assert.equal((await app.api('inventory',{ cookie:owner })).value.find(item => item.id === part.id).quantity,1);
  assert.equal((await app.write(owner,path,{ ...choice,itemId:spare.id })).status,409);
  assert.equal((await app.write(owner,path,{ specId:await need('Second switch',3),itemId:part.id,quantity:3 })).status,409);

  const existing = await app.add(owner,'bom',{ projectId:project.id,itemId:spare.id,required:5 });
  assert.equal((await app.write(owner,path,{ specId:await need('Mismatch',4),itemId:spare.id,quantity:4 })).status,409);
  assert.equal((await lines()).find(row => row.id === existing.id).required,5);
  const reused = await app.write(owner,path,{ specId:await need('Match',5),itemId:spare.id,quantity:5 });
  assert.equal(reused.value.bomId,existing.id);
  assert.equal((await lines()).length,2);
  const plan = (await app.api('projects/' + project.id + '/material-plan',{ cookie:owner })).value;
  assert.deepEqual(plan.unselected.map(row => row.name),['Mismatch','Second switch']);
});

test('one purchase splits across projects with exact cost shares and a single stock receipt', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner'), friend = await app.signIn('friend');
  const part = await app.add(owner,'inventory',{ name:'Fixture magnet' });
  const wrong = await app.add(owner,'inventory',{ name:'Fixture hinge' });
  const lines = [];
  for (const [name,required] of [['Lamp',3],['Clock',3],['Shelf',3]]) {
    const project = await app.add(owner,'projects',{ name });
    lines.push(await app.add(owner,'bom',{ projectId:project.id,itemId:part.id,required }));
  }
  const [a,b,c] = lines;
  const wrongLine = await app.add(owner,'bom',{ projectId:a.projectId,itemId:wrong.id,required:1 });
  const purchase = await app.add(owner,'purchases',{ name:'Magnets',itemId:part.id,bomId:a.id,projectId:a.projectId,quantity:10,status:'Ordered',estimatedSgd:10 });
  const path = 'purchases/' + purchase.id;
  const current = async () => (await app.api('purchases',{ cookie:owner })).value.find(row => row.id === purchase.id);
  const split = async (shares,updatedAt) => app.write(owner,path + '/shares',{ updatedAt:updatedAt ?? (await current()).updatedAt,shares });
  const share = (line,quantity) => ({ bomId:line.id,quantity });
  const bom = async line => (await app.api('bom',{ cookie:owner })).value.find(row => row.id === line.id);

  const thirds = [share(a,3),share(b,3),share(c,3)];
  assert.equal((await app.write(friend,path + '/shares',{ updatedAt:purchase.updatedAt,shares:thirds })).status,403);
  assert.equal((await split([share(a,6),share(b,5)])).status,400);
  assert.equal((await split([share(a,1),share(a,1)])).status,400);
  assert.equal((await split([share(wrongLine,1)])).status,400);
  assert.equal((await split([{ bomId:randomUUID(),quantity:1 }])).status,404);
  assert.equal((await split(thirds,'2020-01-01T00:00:00.000Z')).status,409);
  assert.equal((await bom(a)).ordered,10);

  const saved = await split(thirds,purchase.updatedAt);
  assert.equal(saved.status,200);
  const retry = await split(thirds,purchase.updatedAt);
  assert.equal(retry.status,200);
  assert.equal(retry.value.updatedAt,saved.value.updatedAt);
  assert.deepEqual([saved.value.projectId,saved.value.bomId,saved.value.spare.quantity],[null,null,1]);
  assert.deepEqual(saved.value.shares.map(row => row.estimatedSgd),[3,3,3]);
  for (const line of lines) assert.equal((await bom(line)).ordered,3);

  assert.equal((await app.write(owner,path,{ quantity:8 },'PATCH')).status,409);
  assert.equal((await app.write(owner,path,{ projectId:a.projectId },'PATCH')).status,409);
  assert.equal((await app.write(owner,path,{ itemId:wrong.id },'PATCH')).status,409);
  assert.equal((await app.write(owner,path,{ actualSgd:10.01,shippingSgd:1 },'PATCH')).status,200);
  const costs = await current();
  const cents = [...costs.shares,costs.spare].map(row => Math.round(row.actualSgd * 100));
  assert.equal(cents.reduce((sum,value) => sum + value,0),1001);

  await app.restart();
  assert.equal((await app.api('inventory',{ cookie:owner })).value.find(row => row.id === part.id).quantity,0);
  for (let n=0;n<2;n++) assert.equal((await app.write(owner,path + '/receive',{})).status,200);
  assert.equal((await app.api('inventory',{ cookie:owner })).value.find(row => row.id === part.id).quantity,10);
  assert.equal((await app.api('stock',{ cookie:owner })).value.filter(row => row.kind === 'purchase').length,1);
  const received = await bom(b);
  assert.deepEqual([received.ordered,received.received,received.reserved],[0,3,0]);
  assert.equal(received.actual,(await current()).shares.find(row => row.bomId === b.id).actualSgd);
  assert.equal((await split([share(a,10)])).status,409);
  const exported = Papa.parse((await app.api('csv/purchases',{ cookie:owner })).value,{ header:true }).data[0];
  assert.equal(JSON.parse(exported.shares).length,3);
});

test('giving one project the whole order restores an ordinary linked purchase', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const part = await app.add(owner,'inventory',{ name:'Fixture spring' });
  const lines = [];
  for (const name of ['First','Second']) {
    const project = await app.add(owner,'projects',{ name });
    lines.push(await app.add(owner,'bom',{ projectId:project.id,itemId:part.id,required:2 }));
  }
  const offer = await app.add(owner,'inventory/' + part.id + '/offers',{ supplier:'Springs',variant:'Pack',currency:'SGD',packSize:5,minimumPacks:1,packPrice:'4' });
  const request = { quantity:4,bomId:lines[0].id,offerVersion:offer.updatedAt,intentId:randomUUID() };
  const { purchase } = await app.add(owner,'supplier-offers/' + offer.id + '/plan',request);
  const path = 'purchases/' + purchase.id;
  const first = await app.write(owner,path + '/shares',{ updatedAt:purchase.updatedAt,shares:lines.map(line => ({ bomId:line.id,quantity:2 })) });
  assert.equal(first.status,200);
  assert.deepEqual(first.value.shares.map(row => row.estimatedSgd),[1.6,1.6]);
  assert.equal(first.value.spare.estimatedSgd,0.8);
  assert.equal((await app.add(owner,'supplier-offers/' + offer.id + '/plan',request)).purchase.id,purchase.id);
  assert.equal((await app.write(owner,path,{ status:'Ordered' },'PATCH')).status,200);
  const updatedAt = (await app.api('purchases',{ cookie:owner })).value[0].updatedAt;
  const whole = await app.write(owner,path + '/shares',{ updatedAt,shares:[{ bomId:lines[1].id,quantity:5 }] });
  assert.deepEqual([whole.value.bomId,whole.value.projectId,whole.value.shares.length,whole.value.spare],[lines[1].id,lines[1].projectId,0,null]);
  const cleared = await app.write(owner,path + '/shares',{ updatedAt:whole.value.updatedAt,shares:[] });
  assert.equal(cleared.value.bomId,null);
  assert.deepEqual((await app.api('bom',{ cookie:owner })).value.map(row => row.ordered),[0,0]);
  await app.write(owner,path,{ status:'Cancelled' },'PATCH');
  const cancelled = (await app.api('purchases',{ cookie:owner })).value[0].updatedAt;
  assert.equal((await app.write(owner,path + '/shares',{ updatedAt:cancelled,shares:[{ bomId:lines[0].id,quantity:1 }] })).status,409);
});

test('offer comparison ranks whole-order SGD totals and keeps unpriced offers visible', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner'), friend = await app.signIn('friend');
  const part = await app.add(owner,'inventory',{ name:'Fixture button' });
  const wrong = await app.add(owner,'inventory',{ name:'Fixture knob' });
  const project = await app.add(owner,'projects',{ name:'Fixture panel' });
  const line = await app.add(owner,'bom',{ projectId:project.id,itemId:wrong.id,required:3 });
  const offer = (supplier,currency,packSize,packPrice) => app.add(owner,'inventory/' + part.id + '/offers',
    { supplier,variant:'Standard',currency,packSize,minimumPacks:1,packPrice });
  await offer('Bulk','SGD',100,'10');
  await offer('Singles','SGD',1,'1.20');
  await offer('Import','CNY',5,'10');
  await offer('Dollar','USD',1,'0.50');
  await offer('Oversized','SGD',1_000_000,'1');
  const path = 'inventory/' + part.id + '/compare-offers';
  const compare = data => app.write(owner,path,data);
  const names = result => result.value.map(row => row.offer.supplier);

  const small = await compare({ quantity:3,sgdRates:{ CNY:'0.185' } });
  assert.equal(small.status,200);
  assert.deepEqual(names(small),['Oversized','Import','Singles','Bulk','Dollar']);
  assert.deepEqual(small.value.map(row => row.lowest),[true,false,false,false,false]);
  assert.deepEqual(small.value.map(row => row.quote.estimatedSgd),['1','1.85','3.6','10',null]);
  assert.equal(small.value[3].quote.unitSgd,'0.1');

  const large = await compare({ quantity:1_000_000,sgdRates:{ CNY:'0.185',USD:'1.3' } });
  assert.deepEqual(names(large).slice(0,2),['Oversized','Bulk']);
  const tooMany = await app.add(owner,'inventory/' + part.id + '/offers',{ supplier:'Odd pack',variant:'Standard',currency:'SGD',packSize:3,minimumPacks:1,packPrice:'1' });
  const limited = (await compare({ quantity:1_000_000 })).value.find(row => row.offer.id === tooMany.id);
  assert.equal(limited.quote,null);
  assert.match(limited.error,/stock limit/);

  assert.equal((await compare({ quantity:3,sgdRates:{ CNY:'0' } })).status,400);
  assert.equal((await compare({ quantity:3,bomId:line.id })).status,400);
  assert.equal((await compare({ quantity:0 })).status,400);
  assert.equal((await app.write(friend,path,{ quantity:3 })).status,403);
  assert.equal((await app.api('purchases',{ cookie:owner })).value.length,0);
});

test('assembly planning scales nested demand and counts shared stock, reservations and issues once', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner'), friend = await app.signIn('friend');
  const root = await app.add(owner,'projects',{ name:'Fixture enclosure' });
  const panel = await app.add(owner,'projects',{ name:'Fixture panel',subassemblyOf:root.id,subassemblyQuantity:2 });
  const latch = await app.add(owner,'projects',{ name:'Fixture latch',subassemblyOf:panel.id,subassemblyQuantity:3 });
  const legacy = await app.add(owner,'projects',{ name:'Fixture legacy child',subassemblyOf:root.id });
  app.db.prepare("UPDATE projects SET data=json_remove(data,'$.subassemblyQuantity') WHERE id=?").run(legacy.id);
  const other = await app.add(owner,'projects',{ name:'Independent fixture' });
  const part = await app.add(owner,'inventory',{ name:'Fixture bolt',initial:28 });
  const line = (project,required) => app.add(owner,'bom',{ projectId:project.id,itemId:part.id,required });
  const rootLine = await line(root,4);
  const panelLine = await line(panel,3);
  await line(latch,2);
  await line(legacy,1);
  const otherLine = await line(other,8);
  const move = (bom,kind,quantity) => app.add(owner,'stock',{ bomId:bom.id,itemId:part.id,kind,quantity });
  await move(rootLine,'reserve',4);
  await move(rootLine,'consume',2);
  await move(panelLine,'reserve',2);
  await move(otherLine,'reserve',8);
  const spec = await app.write(owner,'projects/'+panel.id+'/requirements',{ quantity:3,bomId:panelLine.id,specification:{ name:'Selected fastener' } });
  assert.equal(spec.status,200);
  const unknown = await app.write(owner,'projects/'+latch.id+'/requirements',{ quantity:2,specification:{ name:'Untyped clip' } });
  assert.equal(unknown.status,200);
  assert.equal((await app.write(owner,'projects/'+panel.id,{ subassemblyQuantity:0 },'PATCH')).status,400);

  const route = 'projects/'+root.id+'/material-plan';
  const result = await app.api(route,{ cookie:owner });
  assert.equal(result.status,200);
  assert.deepEqual(Object.fromEntries(result.value.projects.map(project => [project.id,project.copies])),{
    [root.id]:1,[panel.id]:2,[latch.id]:6,[legacy.id]:1,
  });
  assert.deepEqual(result.value.parts,[{ id:part.id,name:'Fixture bolt',unit:'pcs',required:23,issued:2,reserved:4,available:14,shortage:3 }]);
  assert.deepEqual(result.value.unselected,[{ id:unknown.value.specId,name:'Untyped clip',required:12 }]);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].reserved,12);
  assert.equal((await app.api(route,{ cookie:friend })).status,403);
  const workspace = await app.add(owner,'workspaces',{ name:'Separate assembly workshop' });
  assert.equal((await app.api(route+'?workspace='+workspace.id,{ cookie:owner })).status,404);
  await app.write(owner,'projects/'+panel.id,{ subassemblyQuantity:5 },'PATCH');
  const revised = (await app.api(route,{ cookie:owner })).value;
  assert.equal(revised.parts[0].required,50);
  assert.equal(revised.parts[0].shortage,30);
  assert.equal(revised.unselected[0].required,30);
  await app.write(owner,'projects/'+panel.id,{ subassemblyQuantity:1_000_000 },'PATCH');
  await app.write(owner,'projects/'+latch.id,{ subassemblyQuantity:1_000_000 },'PATCH');
  await app.add(owner,'projects',{ name:'Out-of-range fixture',subassemblyOf:latch.id,subassemblyQuantity:1_000_000 });
  assert.equal((await app.api(route,{ cookie:owner })).status,409);
});

test('project CSV preserves subassembly copies and will not undo an imported parent that is in use', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const parent = await app.write(owner,'csv/import',{ kind:'projects',csv:'name\nImported parent',selected:[0] });
  assert.equal(parent.status,201);
  const projects = await app.api('projects',{ cookie:owner });
  const parentId = projects.value[0].id;
  const child = { kind:'projects',csv:'name,subassemblyOf,subassemblyQuantity\nImported child,'+parentId+',3' };
  const preview = await app.write(owner,'csv/preview',child);
  assert.equal(preview.value.rows[0].error,null);
  assert.equal(preview.value.rows[0].data.subassemblyQuantity,3);
  const imported = await app.write(owner,'csv/import',{ ...child,selected:[0] });
  assert.equal(imported.status,201);
  const exported = await app.api('csv/projects',{ cookie:owner });
  const rows = Papa.parse(exported.value,{ header:true }).data;
  assert.equal(rows.find(row => row.name === 'Imported child').subassemblyQuantity,'3');
  assert.equal((await app.write(owner,'csv/undo',{ id:parent.value.id })).status,409);
  assert.equal((await app.write(owner,'csv/undo',{ id:imported.value.id })).status,200);
  assert.equal((await app.write(owner,'csv/undo',{ id:parent.value.id })).status,200);
});

test('supplier quotes keep pack prices exact, apply price breaks, and receive stock units once', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const stock = await app.add(owner,'inventory',{ name:'4Ω 2W speaker',initial:3 });
  const path = 'inventory/' + stock.id + '/offers';
  const offer = await app.add(owner,path,{
    supplier:'Pinduoduo fixture',variant:'4Ω 2W · two units',currency:'SGD',packSize:2,minimumPacks:1,
    packPrice:'2.15',tiers:[{ minimumPacks:5,packPrice:'1.90' }],
  });
  const base = 'supplier-offers/' + offer.id;
  const small = await app.write(owner,base + '/quote',{ quantity:1,offerVersion:offer.updatedAt });
  assert.equal(small.status,200);
  assert.equal(small.value.packs,1);
  assert.equal(small.value.orderedUnits,2);
  assert.equal(small.value.originalTotal,'2.15');
  assert.equal(small.value.unitSgd,'1.075');
  const request = { quantity:9,offerVersion:offer.updatedAt,intentId:randomUUID() };
  const volume = await app.write(owner,base + '/quote',request);
  assert.equal(volume.value.packs,5);
  assert.equal(volume.value.orderedUnits,10);
  assert.equal(volume.value.originalTotal,'9.5');
  assert.equal(volume.value.tierAt,5);
  assert.equal((await app.api('purchases',{ cookie:owner })).value.length,0);
  const { purchase } = await app.add(owner,base + '/plan',request);
  const retry = await app.add(owner,base + '/plan',request);
  assert.equal(retry.purchase.id,purchase.id);
  assert.equal((await app.api('purchases',{ cookie:owner })).value.length,1);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].quantity,3);
  assert.equal((await app.write(owner,'purchases/' + purchase.id,{ quantity:9 },'PATCH')).status,409);
  assert.equal((await app.write(owner,'purchases/' + purchase.id,{ status:'Ordered' },'PATCH')).status,200);
  for (let n=0;n<2;n++) assert.equal((await app.write(owner,'purchases/' + purchase.id + '/receive',{})).status,200);
  assert.equal((await app.api('inventory',{ cookie:owner })).value[0].quantity,13);
  assert.equal((await app.api('purchases',{ cookie:owner })).value[0].packSize,2);
});

test('foreign-currency offers require a supplied rate for planning and reject wrong BOM links', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const part = await app.add(owner,'inventory',{ name:'Switch' });
  const other = await app.add(owner,'inventory',{ name:'Wrong switch' });
  const project = await app.add(owner,'projects',{ name:'Fixtures' });
  const line = await app.add(owner,'bom',{ projectId:project.id,itemId:other.id,required:1 });
  const offer = await app.add(owner,'inventory/' + part.id + '/offers',{
    supplier:'Parts supplier',variant:'12 mm',currency:'CNY',packSize:10,minimumPacks:2,packPrice:'6.25',
  });
  const base = 'supplier-offers/' + offer.id;
  const input = { quantity:1,offerVersion:offer.updatedAt };
  const quote = await app.write(owner,base + '/quote',input);
  assert.equal(quote.value.orderedUnits,20);
  assert.equal(quote.value.estimatedSgd,null);
  assert.equal((await app.write(owner,base + '/plan',input)).status,400);
  assert.equal((await app.write(owner,base + '/quote',{ ...input,sgdRate:'0.185',bomId:line.id })).status,400);
  const result = await app.write(owner,base + '/quote',{ ...input,sgdRate:'0.185' });
  assert.equal(result.value.estimatedSgd,'2.3125');
  assert.equal(result.value.unitSgd,'0.115625');
});

test('filament weigh-in and completed print usage preserve reservations and post exactly once', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const project = await app.add(owner,'projects',{ name:'Filament work' });
  const spool = await app.add(owner,'inventory',{
    name:'Black PETG spool',unit:'g',material:'PETG',colour:'Black',initial:500,
    manufacturer:'Synthetic filament',spoolNominalGrams:1000,spoolTareGrams:220,spoolPurchaseSgd:28.50,
  });
  assert.equal(spool.spoolCostPerGram,0.0285);
  const line = await app.add(owner,'bom',{ projectId:project.id,itemId:spool.id,required:500 });
  await app.add(owner,'stock',{ kind:'reserve',itemId:spool.id,bomId:line.id,quantity:100 });
  const getSpool = async () => (await app.api('inventory',{ cookie:owner })).value.find(item => item.id === spool.id);
  const weigh = 'inventory/'+spool.id+'/weigh';
  assert.equal((await app.write(owner,weigh,{ grossGrams:650,updatedAt:spool.updatedAt })).status,409);
  const latest = await getSpool();
  assert.equal((await app.write(friend,weigh,{ grossGrams:650,updatedAt:latest.updatedAt })).status,403);
  assert.equal((await app.write(owner,weigh,{ grossGrams:300,updatedAt:latest.updatedAt })).status,409);
  assert.equal((await app.write(owner,weigh,{ grossGrams:200,updatedAt:latest.updatedAt })).status,400);
  const weighed = await app.write(owner,weigh,{ grossGrams:650,updatedAt:latest.updatedAt });
  assert.equal(weighed.status,200);
  assert.equal(weighed.value.quantity,430);
  assert.equal(weighed.value.available,330);
  const job = await app.add(owner,'prints',{ name:'Bracket print',material:'PETG',spoolId:spool.id,status:'Completed' });
  const use = 'prints/'+job.id+'/filament';
  assert.equal((await app.write(owner,use,{ grams:331,updatedAt:job.updatedAt })).status,409);
  const posted = await Promise.all([1,2].map(() => app.write(owner,use,{ grams:80,updatedAt:job.updatedAt })));
  assert.deepEqual(posted.map(result => result.status),[200,200]);
  assert.equal(posted[0].value.actualGrams,80);
  assert.equal(posted[0].value.filamentUsedGrams,80);
  assert.equal((await app.write(owner,use,{ grams:81,updatedAt:posted[0].value.updatedAt })).status,409);
  assert.equal((await app.write(owner,'prints/'+job.id,{ spoolId:null,updatedAt:posted[0].value.updatedAt },'PATCH')).status,409);
  await app.restart();
  assert.equal((await getSpool()).quantity,350);
  assert.equal((await getSpool()).reserved,100);
  const history = (await app.api('stock',{ cookie:owner })).value;
  assert.deepEqual(history.filter(row => row.printId === job.id).map(row => row.quantity),[80]);
  assert.equal((await app.api('prints',{ cookie:owner })).value[0].filamentUsedGrams,80);
});

test('model files stay scoped and report duplicate geometry under another name', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const workshop = await app.add(owner,'workspaces',{ name:'Fixture workshop' });
  const scoped = path => path+(path.includes('?') ? '&' : '?')+'workspace='+workshop.id;
  const original = await app.add(owner,scoped('models'),{
    name:'Cable guide',tags:['PETG','petg','bench'],collections:['Tooling','Prototypes'],
    sourceUrl:'https://example.test/cable-guide',licence:'CC BY 4.0',
  });
  const copy = await app.add(owner,scoped('models'),{ name:'Workshop guide',parentId:original.id });
  const geometry = 'solid fixture\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid fixture\n';
  const upload = (model,name,raw) => app.api(scoped('files?target=models&id='+model.id+'&name='+name),{
    cookie:owner,method:'POST',type:'application/octet-stream',raw,
  });
  const first = await upload(original,'guide.stl',geometry);
  const duplicate = await upload(copy,'different.stl',geometry);
  assert.equal(first.status,201);
  assert.equal(duplicate.status,201);
  assert.equal(duplicate.value.hash,first.value.hash);
  assert.deepEqual(duplicate.value.identicalModels,[{ id:original.id,name:'Cable guide' }]);
  const second = await upload(original,'guide.stl',geometry.replace('vertex 1 0 0','vertex 2 0 0'));
  assert.equal(second.value.version,2);
  assert.equal((await app.write(owner,'workspaces/'+workshop.id+'/members',{ username:'friend',role:'friend' })).status,200);
  assert.equal((await app.api(scoped('models'),{ cookie:friend })).status,403);
  assert.equal((await app.api(scoped('files/'+first.value.id),{ cookie:friend })).status,404);
  assert.equal((await app.api('files/'+first.value.id,{ cookie:owner })).status,404);
  assert.equal((await app.api(scoped('files/'+first.value.id),{ cookie:owner })).value,geometry);
  assert.equal((await app.write(owner,'prints',{ name:'Outside workshop',modelId:original.id })).status,404);
  const print = await app.add(owner,scoped('prints'),{ name:'Guide batch',modelId:original.id });
  assert.equal(print.modelId,original.id);
  assert.equal((await app.write(owner,scoped('models/'+original.id),{
    updatedAt:original.updatedAt,parentId:copy.id,
  },'PATCH')).status,409);
  await app.restart();
  const models = (await app.api(scoped('models'),{ cookie:owner })).value;
  assert.deepEqual(models.find(row => row.id === original.id).tags,['PETG','bench']);
  assert.deepEqual(models.find(row => row.id === original.id).collections,['Tooling','Prototypes']);
  assert.equal(models.find(row => row.id === original.id).licence,'CC BY 4.0');
  assert.equal(models.find(row => row.id === copy.id).parentId,original.id);
});

test('model thumbnails and geometry survive backup and restore', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const model = await app.add(owner,'models',{ name:'Model to restore' });
  const other = await app.add(owner,'models',{ name:'Unrelated model' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=','base64');
  const upload = (name,raw) => app.api('files?target=models&id='+model.id+'&name='+name,{
    cookie:owner,method:'POST',type:'application/octet-stream',raw,
  });
  const photo = await upload('thumbnail.png',png);
  assert.equal(photo.status,201);
  assert.equal((await app.write(owner,'models/'+other.id,{ thumbnailId:photo.value.id,updatedAt:other.updatedAt },'PATCH')).status,400);
  const updated = await app.write(owner,'models/'+model.id,{ thumbnailId:photo.value.id,updatedAt:model.updatedAt },'PATCH');
  assert.equal(updated.status,200);
  const geometry = await upload('fixture.stl','solid fixture\nendsolid fixture\n');
  assert.equal(geometry.status,201);
  assert.equal((await app.write(owner,'files/'+photo.value.id+'/trash',{})).status,200);
  assert.equal((await app.api('models/'+model.id,{ cookie:owner })).value.thumbnailId,null);
  assert.equal((await app.write(owner,'files/'+photo.value.id+'/restore',{})).status,200);
  const backup = join(app.root,'model-backup');
  const restored = join(app.root,'restored-model-backup');
  backupWorkspace(app.db,app.root,backup);
  restoreWorkspace(backup,restored);
  const second = await setup(t,restored);
  const session = await second.signIn('owner');
  const record = await second.api('models/'+model.id,{ cookie:session });
  assert.equal(record.value.thumbnailId,photo.value.id);
  const preview = await second.api('files/'+photo.value.id+'?preview=1',{ cookie:session });
  assert.equal(preview.response.headers.get('content-type'),'image/png');
  assert.equal((await second.api('files/'+geometry.value.id,{ cookie:session })).value,'solid fixture\nendsolid fixture\n');
});

test('verified requester invitations grant only the invited workshop and survive provider outage', async t => {
  const provider = authFixture();
  const url = await provider.start();
  t.after(() => provider.close());
  const app = await setup(t,undefined,{ requesterAuth:{ url,key:'sb_publishable_fixture',google:true } });
  const owner = await app.signIn('owner');
  const workshop = await app.add(owner,'workspaces',{ name:'Requester workshop' });
  const path = 'workspaces/'+workshop.id+'/invites';
  const scoped = name => name+'?workspace='+workshop.id;
  const email = 'invited@example.test';
  const password = 'initial password for requester';
  const invitation = await app.add(owner,path,{ email });
  const invite = new URLSearchParams(new URL(invitation.link).hash.split('?')[1]).get('invite');
  assert.match(invite,/^[\da-f]{64}$/);
  const call = (action,data) => app.write(null,'requester-auth/'+action,data);
  assert.equal((await call('sign-up',{ email:'wrong@example.test',password,invite })).status,403);
  assert.equal((await call('sign-up',{ email,password,invite })).status,202);
  assert.equal((await call('sign-in',{ email,password,invite })).status,401);
  const verified = await call('verify',{ email,code:'123456',invite });
  assert.equal(verified.status,200,JSON.stringify(verified.value));
  assert.equal(verified.value.actor.role,'friend');
  assert.equal(verified.value.actor.requester,true);
  assert.deepEqual(verified.value.workspaces.map(row => [row.id,row.role]),[[workshop.id,'friend']]);
  const requester = verified.response.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await app.api('requests',{ cookie:requester })).status,404);
  assert.equal((await app.api(scoped('inventory'),{ cookie:requester })).status,403);
  assert.equal((await app.api(path,{ cookie:requester })).status,403);
  assert.equal((await app.write(owner,'workspaces/'+workshop.id+'/members',{
    username:verified.value.actor.username,role:'owner',
  })).status,403);
  const print = await app.add(requester,scoped('requests'),{ name:'Handle',modelUrl:'https://example.test/model' });
  assert.equal((await app.api(scoped('requests/'+print.id),{ cookie:requester })).status,200);
  const profile = await app.write(requester,'requester-auth/profile',{ displayName:'Example maker' },'PATCH');
  assert.deepEqual(profile.value,{ email,displayName:'Example maker' });
  assert.equal((await call('sign-in',{ email,password,invite })).status,403);
  assert.equal((await call('recover',{ email })).status,202);
  const newPassword = 'changed requester password';
  assert.equal((await call('reset',{ email,code:'654321',password:newPassword })).status,200);
  assert.equal((await app.api('session',{ cookie:requester })).value.actor,null);
  assert.equal((await call('sign-in',{ email,password:newPassword })).status,200);
  provider.setOffline(true);
  assert.equal((await call('sign-in',{ email,password:newPassword })).status,503);
  assert.ok(await app.signIn('owner'));
  assert.equal((await app.api('inventory',{ cookie:owner })).status,200);
});

test('Google fixture matches the PKCE verifier and consumes the browser flow once', async t => {
  const provider = authFixture();
  const url = await provider.start();
  t.after(() => provider.close());
  const app = await setup(t,undefined,{ requesterAuth:{ url,key:'sb_publishable_fixture',google:true,apple:true } });
  const owner = await app.signIn('owner');
  const invitation = await app.add(owner,'workspaces/personal/invites',{ email:'google-fixture@example.test' });
  const invite = new URLSearchParams(new URL(invitation.link).hash.split('?')[1]).get('invite');
  assert.equal((await app.api('requester-auth')).value.apple,false);
  const begin = await app.write(null,'requester-auth/oauth',{ provider:'google',invite });
  assert.equal(begin.status,200);
  const flow = begin.response.headers.getSetCookie()[0].split(';')[0];
  const external = await fetch(begin.value.url,{ redirect:'manual' });
  const callback = external.headers.get('location');
  assert.equal(external.status,303);
  const withoutFlow = await fetch(callback,{ redirect:'manual' });
  assert.equal(withoutFlow.headers.get('location'),'/#requester?error=sign-in');
  const completed = await fetch(callback,{ headers:{ Cookie:flow },redirect:'manual' });
  assert.equal(completed.headers.get('location'),'/#requester?resume=1');
  const staged = completed.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await app.api('session',{ cookie:staged })).value.actor,null);
  assert.equal((await app.write(owner+'; '+staged,'requester-auth/finish',{})).status,409);
  assert.equal((await app.api('session',{ cookie:owner })).value.actor.role,'owner');
  const finished = await app.write(staged,'requester-auth/finish',{});
  assert.equal(finished.status,200);
  const session = finished.response.headers.getSetCookie().find(value => !value.split('=')[0].endsWith('_oauth')).split(';')[0];
  assert.equal((await app.write(staged,'requester-auth/finish',{})).status,401);
  const actor = (await app.api('session',{ cookie:session })).value.actor;
  assert.equal(actor.role,'friend');
  assert.equal(actor.requester,true);
  const replay = await fetch(callback,{ headers:{ Cookie:flow },redirect:'manual' });
  assert.equal(replay.headers.get('location'),'/#requester?error=sign-in');
});

test('exports model metadata and imports measured spool fields through the reviewed CSV boundary', async t => {
  const app = await setup(t);
  const owner = await app.signIn('owner');
  const friend = await app.signIn('friend');
  const model = await app.add(owner,'models',{ name:'=Formula-like name',tags:['PETG','bench'],licence:'CC BY 4.0' });
  const exported = await app.api('csv/models',{ cookie:owner });
  assert.equal(exported.status,200);
  assert.match(exported.response.headers.get('content-disposition'),/models\.csv/);
  const [row] = Papa.parse(exported.value,{ header:true }).data;
  assert.deepEqual([row.id,row.name,row.licence,JSON.parse(row.tags)],[model.id,"'=Formula-like name",'CC BY 4.0',['PETG','bench']]);
  assert.equal((await app.api('csv/models',{ cookie:friend })).status,403);

  const csv = 'name,unit,material,spoolNominalGrams,spoolTareGrams,spoolPurchaseSgd,initial\nFixture spool,g,PETG,1000,220,28.50,430';
  const preview = await app.write(owner,'csv/preview',{ kind:'inventory',csv });
  assert.equal(preview.value.rows[0].error,null);
  assert.equal(preview.value.rows[0].data.spoolTareGrams,220);
  assert.equal((await app.write(owner,'csv/import',{ kind:'inventory',csv,selected:[0] })).value.count,1);
  const [spool] = Papa.parse((await app.api('csv/inventory',{ cookie:owner })).value,{ header:true }).data;
  assert.deepEqual([spool.quantity,spool.spoolCostPerGram],['430','0.0285']);
});
