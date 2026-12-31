import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { secret, setup, withoutAccountSecurity } from './fixtures/workshop.mjs';

const localDate = (days = 0) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return [day.getFullYear(),String(day.getMonth() + 1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');
};
const entry = (amount,extra = {}) => ({ id:randomUUID(),kind:'payment',amount,method:'PayNow',paidOn:localDate(),note:'',...extra });
const refused = async (call,status,pattern) => {
  const result = await call;
  assert.equal(result.status,status,JSON.stringify(result.value));
  if (pattern) assert.match(result.value.error,pattern);
};

async function requested(t) {
  const app = await setup(t);
  const friend = await app.signIn('friend');
  const { value:{ id } } = await app.api('requests',{ cookie:friend,data:{ name:'Desk hook',copies:2,modelUrl:'https://example.test/hook' } });
  const path = 'requests/' + id;
  const act = (cookie,step,data = {}) => app.api(path + '/' + step,{ cookie,data });
  return { app,friend,path,act,id,
    pay:data => act(app.owner,'payment',data),remove:payment => act(app.owner,'remove-payment',{ id:payment }),
    quote:(price,previousVersion = 0) => act(app.owner,'quote',{ previousVersion,base:'fixed',price }),
    see:async cookie => (await app.api(path,{ cookie })).value };
}

async function accepted(t,price = 10) {
  const request = await requested(t);
  await request.quote(price);
  assert.equal((await request.act(request.friend,'accept',{ version:1 })).value.status,'Approved');
  return request;
}

const figures = ({ value:{ payments } }) => [payments.price,payments.paid,payments.refunded,payments.due,payments.overpaid];

test('a deposit and the rest settle the agreed price',async t => {
  const { app,pay } = await accepted(t);
  assert.deepEqual(figures(await pay(entry(6))),[10,6,0,4,0]);
  const due = async () => (await app.api('requests',{ cookie:app.owner })).value[0].due;
  assert.equal(await due(),4);
  assert.deepEqual(figures(await pay(entry(4,{ method:'Cash' }))),[10,10,0,0,0]);
  assert.equal(await due(),0);
});

test('a repeated payment is recorded once',async t => {
  const { pay,see,app } = await accepted(t);
  const payment = entry(6);
  const sent = await Promise.all([pay(payment),pay(payment)]);
  assert.deepEqual(sent.map(result => result.status),[200,200]);
  assert.equal((await see(app.owner)).payments.entries.length,1);
  await refused(pay({ ...payment,amount:7 }),409,/already/i);
});

test('an overpayment is shown and a refund cannot exceed what was received',async t => {
  const { pay } = await accepted(t);
  assert.deepEqual(figures(await pay(entry(12))),[10,12,0,0,2]);
  assert.deepEqual(figures(await pay(entry(2,{ kind:'refund' }))),[10,12,2,0,0]);
  await refused(pay(entry(10.01,{ kind:'refund' })),409,/received/i);
  assert.deepEqual(figures(await pay(entry(3,{ kind:'refund' }))),[10,12,5,3,0]);
});

test('removing a payment cannot leave more refunded than received',async t => {
  const { pay,remove,see,app } = await accepted(t);
  const payment = entry(5),refund = entry(5,{ kind:'refund' });
  await pay(payment);await pay(refund);
  await refused(remove(payment.id),409,/refund/i);
  assert.equal((await remove(refund.id)).status,200);
  assert.deepEqual(figures(await remove(payment.id)),[10,0,0,10,0]);
  const first = (await see(app.owner)).payments.entries.find(row => row.id === payment.id).removedAt;
  assert.ok(first);
  assert.equal((await remove(payment.id)).value.payments.entries.find(row => row.id === payment.id).removedAt,first);
  await refused(remove(randomUUID()),404);
});

test('a changed price is not owed until it is accepted',async t => {
  const { app,friend,pay,quote,act,see } = await accepted(t);
  await pay(entry(6));
  const { payments } = (await quote(14,1)).value;
  assert.deepEqual([payments.state,payments.price,payments.due,payments.overpaid,payments.paid],['waiting',null,null,null,6]);
  assert.equal((await see(friend)).payments.due,null);
  await refused(pay(entry(1)),409);
  assert.deepEqual(figures(await act(friend,'accept',{ version:2 })),[14,6,0,8,0]);
  assert.equal((await app.api('requests',{ cookie:app.owner })).value[0].due,8);
});

test('an unknown price stays unknown',async t => {
  const { app,act,pay } = await requested(t);
  await act(app.owner,'review',{ status:'Approved' });
  const { payments } = (await pay(entry(6))).value;
  assert.deepEqual([payments.state,payments.price,payments.due,payments.overpaid,payments.paid],['none',null,null,null,6]);
  assert.equal((await app.api('requests',{ cookie:app.owner })).value[0].due,null);
});

test('a free print has nothing to pay',async t => {
  const { app,act,see } = await requested(t);
  await act(app.owner,'quote',{ previousVersion:0,base:'free' });
  const { payments } = await see(app.owner);
  assert.deepEqual([payments.state,payments.price,payments.due],['agreed',0,0]);
});

test('payments follow the request’s status',async t => {
  const { app,friend,act,pay,quote } = await requested(t);
  await refused(pay(entry(5)),409);
  await quote(10);
  await refused(pay(entry(5)),409);
  await act(friend,'accept',{ version:1 });
  await pay(entry(5));
  await act(app.owner,'review',{ status:'Cancelled' });
  await refused(pay(entry(5)),409);
  const cancelled = (await pay(entry(5,{ kind:'refund' }))).value.payments;
  assert.deepEqual([cancelled.state,cancelled.due,cancelled.overpaid,cancelled.paid,cancelled.refunded],['closed',0,0,5,5]);
  const other = await requested(t);
  await other.act(other.app.owner,'review',{ status:'Rejected' });
  await refused(other.pay(entry(5)),409);
});

test('a failed print still keeps its price and accepts payment',async t => {
  const { app,act,pay } = await accepted(t);
  const print = (await act(app.owner,'convert')).value;
  await app.api('prints/' + print.id,{ cookie:app.owner,method:'PATCH',data:{ status:'Failed' } });
  const result = await pay(entry(6));
  assert.equal(result.value.status,'Under review');
  assert.deepEqual(figures(result),[10,6,0,4,0]);
});

test('only the owner records payments and sees notes',async t => {
  const { app,friend,act,pay,remove,see } = await accepted(t);
  const kept = entry(6,{ note:'Private reminder' }),wrong = entry(1);
  await pay(kept);await pay(wrong);await remove(wrong.id);
  await refused(act(friend,'payment',entry(1)),403);
  await refused(act(friend,'remove-payment',{ id:kept.id }),403);
  await refused(act(await app.signIn('guest'),'payment',entry(1)),404);
  const { payments } = await see(friend);
  assert.deepEqual([payments.paid,payments.due],[6,4]);
  assert.deepEqual(payments.entries.map(row => Object.keys(row).sort()),[['amount','createdAt','id','kind','method','paidOn']]);
  assert.ok(!JSON.stringify(await see(friend)).includes('Private reminder'));
  assert.ok(!('due' in (await app.api('requests',{ cookie:friend })).value[0]));
  const owner = (await see(app.owner)).payments;
  assert.deepEqual([owner.entries.length,owner.entries.find(row => row.id === kept.id).note],[2,'Private reminder']);
});

test('a guest sees their balance and cannot record a payment',async t => {
  const app = await setup(t);
  const key = secret(),id = randomUUID();
  await app.api('guest/requests',{ key:await app.link(),data:{ guestName:'Sam',name:'Hook',modelUrl:'https://example.test/hook',trackingKey:key,clientRequestId:id } });
  await app.api('requests/' + id + '/quote',{ cookie:app.owner,data:{ previousVersion:0,base:'fixed',price:12 } });
  await app.api('guest/accept',{ key,data:{ version:1 } });
  await app.api('requests/' + id + '/payment',{ cookie:app.owner,data:entry(5,{ note:'Private reminder' }) });
  const { value } = await app.api('guest/request',{ key });
  assert.deepEqual([value.payments.due,value.payments.entries.length],[7,1]);
  assert.ok(!JSON.stringify(value).includes('Private reminder'));
  for (const step of ['payment','remove-payment']) await refused(app.api('guest/' + step,{ key,data:entry(1) }),404);
});

test('invalid amounts and dates are refused',async t => {
  const { pay } = await accepted(t);
  for (const change of [{ amount:0 },{ amount:-5 },{ amount:1.234 },{ amount:1_000_000.01 },{ amount:'6' },{ paidOn:'2026-02-30' },{ paidOn:'' },{ paidOn:localDate(1) },
    { method:'Card' },{ kind:'gift' },{ id:'one' },{ note:'x'.repeat(501) },{ surprise:1 }]) {
    await refused(pay({ ...entry(6),...change }),400);
  }
  assert.equal((await pay(entry(0.01))).value.payments.due,9.99);
});

test('an existing workspace gains payments without losing files',async t => {
  const { app,friend,path,see } = await accepted(t);
  const project = (await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } })).value;
  const attach = await app.api('files?target=projects&id=' + project.id + '&name=notes.txt',{ cookie:app.owner,raw:Buffer.from('wire it up') });
  assert.equal(attach.status,201);
  await app.restart(() => {
    const db = new DatabaseSync(join(app.root,'makerhub.sqlite'));
    db.exec(withoutAccountSecurity + 'DROP TABLE request_payments; PRAGMA user_version=15');
    db.close();
  });
  assert.deepEqual((await app.api('files?target=projects&id=' + project.id,{ cookie:app.owner })).value.map(file => [file.id,file.hash]),[[attach.value.id,attach.value.hash]]);
  const seen = (await app.api(path,{ cookie:friend })).value;
  assert.deepEqual([seen.pricing.total,seen.payments.paid,seen.payments.due],[10,0,10]);
  assert.equal((await see(app.owner)).payments.entries.length,0);
});
