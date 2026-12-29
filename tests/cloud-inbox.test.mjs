import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { deliverRequest } from '../shared/cloud-inbox.mjs';
import { digest } from '../server/files.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE receipts (id TEXT PRIMARY KEY, fingerprint TEXT, submitted TEXT)');
  const bytes = Buffer.from('solid model\nendsolid model\n');
  const envelope = { version:1,id:randomUUID(),submittedAt:'2026-12-29T15:35:00.000Z',attachments:[{ id:randomUUID(),sha256:digest(bytes),size:bytes.length }] };
  const state = { failed:false,unavailable:false,body:bytes,verified:0,acknowledged:0 };
  const store = {
    receipt: id => db.prepare('SELECT fingerprint FROM receipts WHERE id=?').get(id)?.fingerprint,
    commit: (request,fingerprint,attachments) => {
      assert.equal(attachments[0].toString(),bytes.toString());
      db.prepare('INSERT INTO receipts VALUES (?,?,?)').run(request.id,fingerprint,request.submittedAt);
    },
  };
  const inbox = {
    read: () => {
      state.verified += 1;
      if (state.unavailable) throw new Error('Inbox unavailable');
      return state.body;
    },
    acknowledge: () => {
      if (state.failed) throw new Error('Acknowledgement lost');
      state.acknowledged += 1;
    },
  };
  return { envelope,state,db,store,inbox };
}

test('cloud inbox fixture retries after an outage without acknowledging an uncommitted request',async t => {
  const { envelope,state,db,store,inbox } = fixture(t);
  state.unavailable = true;
  await assert.rejects(deliverRequest(envelope,inbox,store),/unavailable/);
  assert.equal(state.acknowledged,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,0);
  state.unavailable = false;
  await deliverRequest(envelope,inbox,store);
  assert.equal(state.acknowledged,1);
  assert.equal(db.prepare('SELECT submitted FROM receipts').get().submitted,envelope.submittedAt);
});

test('cloud inbox fixture rejects corrupt attachments and acknowledges only one committed copy after retry',async t => {
  const { envelope,state,db,store,inbox } = fixture(t);
  const original = state.body;
  state.body = Buffer.alloc(original.length,0);
  await assert.rejects(deliverRequest(envelope,inbox,store),/integrity/);
  assert.equal(state.acknowledged,0);
  state.body = original;
  state.failed = true;
  await assert.rejects(deliverRequest(envelope,inbox,store),/Acknowledgement lost/);
  state.failed = false;
  await deliverRequest(envelope,inbox,store);
  assert.equal(state.verified,2);
  assert.equal(state.acknowledged,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,1);
  await assert.rejects(deliverRequest({ ...envelope,submittedAt:'2026-12-29T16:10:37.000Z' },inbox,store),/changed/);
});
