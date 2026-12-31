import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { secret, setup } from './fixtures/workshop.mjs';

async function workshop(t) {
  const app = await setup(t),key = await app.link();
  const send = async (name = 'Hook') => {
    const data = { guestName:'Sam',name,modelUrl:'https://example.test/hook',clientRequestId:randomUUID(),trackingKey:secret() };
    assert.equal((await app.api('guest/requests',{ key,data })).status,201);
    return { id:data.clientRequestId,track:data.trackingKey };
  };
  const act = (id,step,data = {},cookie = app.owner) => app.api('requests/' + id + '/' + step,{ cookie,data });
  const row = async id => (await app.api('requests',{ cookie:app.owner })).value.find(item => item.id === id);
  const remove = async (id,cookie = app.owner,updatedAt) => app.api('requests/' + id + '?' + new URLSearchParams({ updatedAt:updatedAt ?? (await row(id))?.updatedAt ?? 'x' }),{ cookie,method:'DELETE' });
  return { app,send,act,row,remove };
}

test('a finished request moves to History and back with everything it holds',async t => {
  const { app,send,act,row } = await workshop(t);
  const { id,track } = await send();
  assert.equal((await act(id,'clear')).status,409,'an open request cannot be cleared by accident');
  await act(id,'review',{ status:'Rejected',message:'Too large for the printer.' });
  assert.equal((await act(id,'clear',{},await app.signIn('friend'))).status,404);
  const before = await row(id);
  assert.equal(before.clearedAt,null);
  const cleared = await act(id,'clear');
  assert.equal(cleared.status,200,JSON.stringify(cleared.value));
  assert.match((await row(id)).clearedAt,/^20/);
  assert.equal((await row(id)).updatedAt,before.updatedAt);
  const seen = (await app.api('guest/request',{ key:track })).value;
  assert.deepEqual([seen.status,seen.messages.length,seen.clearedAt],['Rejected',1,undefined],'their link still works and says nothing about it');
  assert.equal((await act(id,'restore')).status,200);
  assert.equal((await row(id)).clearedAt,null);
});

test('deleting a closed request removes it, its messages and its files for good',async t => {
  const { app,send,act,row,remove } = await workshop(t);
  const { id,track } = await send(),other = await send('Shelf');
  await app.api('guest/files?name=hook.stl',{ key:track,raw:Buffer.from('solid hook\nendsolid hook\n') });
  await act(id,'message',{ message:'Which side?' });
  assert.equal((await remove(id)).status,409,'an open request has to be closed first');
  await act(id,'review',{ status:'Rejected' });
  assert.equal((await remove(id,await app.signIn('friend'))).status,403);
  assert.equal((await remove(id,app.owner,'2020-01-01')).status,409);
  const result = await remove(id);
  assert.equal(result.status,200,JSON.stringify(result.value));
  assert.equal(await row(id),undefined);
  assert.equal((await app.api('guest/request',{ key:track })).status,404);
  assert.equal(readdirSync(join(app.root,'blobs')).length,0);
  assert.equal(app.db.prepare('SELECT count(*) AS total FROM messages').get().total,0);
  assert.equal(app.db.prepare('PRAGMA foreign_key_check').all().length,0);
  assert.ok(await row(other.id));
});

test('a request with money recorded can be cleared but not deleted',async t => {
  const { app,send,act,row,remove } = await workshop(t);
  const { id,track } = await send();
  await act(id,'quote',{ previousVersion:0,base:'fixed',price:12 });
  assert.equal((await app.api('guest/accept',{ key:track,data:{ version:1 } })).status,200);
  const print = (await act(id,'convert')).value;
  await act(id,'payment',{ id:randomUUID(),kind:'payment',amount:5,method:'Cash',paidOn:'2026-12-31' });
  const patched = await app.api('prints/' + print.id,{ cookie:app.owner,method:'PATCH',data:{ status:'Completed' } });
  assert.equal(patched.status,200,JSON.stringify(patched.value));
  assert.equal((await act(id,'review',{ status:'Collected' })).status,200);
  const refused = await remove(id);
  assert.equal(refused.status,409);
  assert.match(refused.value.error,/payment/);
  assert.equal((await act(id,'clear')).status,200);
  assert.equal((await row(id)).due,7);

  const second = await send('Shelf');
  await act(second.id,'review',{ status:'Approved' });
  const job = (await act(second.id,'convert')).value;
  await app.api('prints/' + job.id,{ cookie:app.owner,method:'PATCH',data:{ status:'Cancelled' } });
  assert.equal((await remove(second.id)).status,200);
  const kept = (await app.api('prints',{ cookie:app.owner })).value.find(item => item.id === job.id);
  assert.equal(kept.requestId,null,'the print job stays');
});
