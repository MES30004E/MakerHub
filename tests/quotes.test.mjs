import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { secret, setup, withoutAccountSecurity } from './fixtures/workshop.mjs';

async function requested(t) {
  const app = await setup(t);
  const friend = await app.signIn('friend');
  const created = await app.api('requests',{ cookie:friend,data:{ name:'Desk hook',copies:2,modelUrl:'https://example.test/hook' } });
  assert.equal(created.status,201);
  const path = 'requests/' + created.value.id;
  const act = (cookie,step,data = {}) => app.api(path + '/' + step,{ cookie,data });
  return { app,friend,path,act,id:created.value.id,
    quote:(data,previousVersion = 0) => act(app.owner,'quote',{ previousVersion,...data }),
    see:async cookie => (await app.api(path,{ cookie })).value };
}
const cost = { grams:60,ratePerKg:20,consumables:0.6 };
const refused = async (call,status,pattern) => {
  const result = await call;
  assert.equal(result.status,status,JSON.stringify(result.value));
  if (pattern) assert.match(result.value.error,pattern);
};

test('a quote adds labour and a discount to the production cost of every copy',async t => {
  const { quote } = await requested(t);
  const { value } = await quote({ base:'cost',...cost,labourType:'hourly',labourHours:1,labourRate:10,discountType:'amount',discount:3,note:'Ready Friday.' });
  assert.equal(value.status,'Quoted');
  assert.equal(value.quote,10);
  assert.deepEqual(value.pricing.lines,[
    { label:'Materials and printing',amount:3 },{ label:'Labour and design',amount:10 },{ label:'Discount',amount:-3 }]);
  assert.equal(value.pricing.estimatedCost,3);
  assert.equal(value.pricing.note,'Ready Friday.');
});

test('labour and percentage discounts round to exact cents',async t => {
  const { quote } = await requested(t);
  const { value } = await quote({ base:'fixed',price:0.1,labourType:'hourly',labourHours:1.15,labourRate:8.7,discountType:'percent',discount:12.5 });
  assert.deepEqual(value.pricing.lines.map(line => line.amount),[0.1,10.01,-1.26]);
  assert.equal(value.quote,8.85);
});

test('a discount larger than the price stops at zero and needs no acceptance',async t => {
  const { quote } = await requested(t);
  const { value } = await quote({ base:'fixed',price:5,discountType:'amount',discount:8 });
  assert.deepEqual([value.quote,value.status,value.pricing.lines[1].amount],[0,'Approved',-5]);
});

test('a free quote is approved straight away',async t => {
  const { quote } = await requested(t);
  const { value } = await quote({ base:'free' });
  assert.deepEqual([value.quote,value.status,value.pricing.acceptedBy],[0,'Approved','free']);
});

test('an unknown production cost cannot be charged and stays unknown elsewhere',async t => {
  const { quote } = await requested(t);
  await refused(quote({ base:'cost',ratePerKg:20 }),400,/filament/i);
  await refused(quote({ base:'cost',grams:60 }),400,/filament/i);
  const { value } = await quote({ base:'fixed',price:9 });
  assert.equal(value.pricing.estimatedCost,null);
});

test('incomplete or imprecise quote terms are refused',async t => {
  const { quote } = await requested(t);
  for (const data of [{ base:'fixed' },{ base:'fixed',price:1.005 },{ base:'fixed',price:-1 },{ base:'fixed',price:5,labourType:'hourly',labourHours:1 },
    { base:'fixed',price:5,labourType:'flat' },{ base:'fixed',price:5,discountType:'percent',discount:101 },{ base:'gift' },{ base:'fixed',price:5,surprise:1 }]) {
    await refused(quote(data),400);
  }
});

test('a preview prices the terms without sending them',async t => {
  const { app,act,see } = await requested(t);
  const preview = await act(app.owner,'quote-preview',{ previousVersion:0,base:'fixed',price:9 });
  assert.equal(preview.status,200);
  assert.equal(preview.value.total,9);
  assert.deepEqual([(await see(app.owner)).status,(await see(app.owner)).pricing],['Submitted',null]);
});

test('the friend sees the price but not the costs behind it',async t => {
  const { app,friend,quote,see } = await requested(t);
  await quote({ base:'fixed',price:20,...cost });
  const seen = await see(friend);
  assert.deepEqual(seen.pricing.lines,[{ label:'Price',amount:20 }]);
  for (const field of ['estimatedCost','terms','history']) assert.ok(!(field in seen.pricing),field);
  assert.equal((await see(app.owner)).pricing.estimatedCost,3);
});

test('only the current price can be accepted',async t => {
  const { app,friend,quote,act,see } = await requested(t);
  await quote({ base:'fixed',price:12 });
  await quote({ base:'fixed',price:15 },1);
  await refused(act(friend,'accept',{ version:1 }),409,/changed/);
  const accepted = await act(friend,'accept',{ version:2 });
  assert.deepEqual([accepted.value.status,accepted.value.pricing.acceptedBy],['Approved','friend']);
  assert.equal((await act(friend,'accept',{ version:2 })).status,200);
  assert.deepEqual((await see(app.owner)).pricing.history.map(entry => [entry.version,entry.total,entry.acceptedBy]),[[2,15,'friend'],[1,12,null]]);
});

test('sending a quote twice keeps one version and a stale editor is refused',async t => {
  const { app,quote,see } = await requested(t);
  const results = await Promise.all([1,2].map(() => quote({ base:'fixed',price:12 })));
  assert.deepEqual(results.map(result => result.status),[200,200]);
  assert.equal((await see(app.owner)).pricing.history.length,1);
  await refused(quote({ base:'fixed',price:14 }),409,/changed/);
});

test('a retried quote does not undo an acceptance',async t => {
  const { friend,quote,act } = await requested(t);
  await quote({ base:'fixed',price:12 });
  await act(friend,'accept',{ version:1 });
  assert.equal((await quote({ base:'fixed',price:12 })).value.status,'Approved');
});

test('a new price after acceptance needs accepting again',async t => {
  const { app,friend,quote,act } = await requested(t);
  await quote({ base:'fixed',price:12 });
  await act(friend,'accept',{ version:1 });
  assert.equal((await quote({ base:'fixed',price:18 },1)).value.status,'Quoted');
  await refused(act(app.owner,'review',{ status:'Approved' }),409,/accept/i);
  await refused(act(app.owner,'convert'),409);
});

test('the owner records an acceptance made elsewhere with a note',async t => {
  const { app,quote,act } = await requested(t);
  await quote({ base:'fixed',price:12 });
  await refused(act(app.owner,'accept',{ version:1 }),400);
  const { value } = await act(app.owner,'accept',{ version:1,note:'Agreed on Telegram' });
  assert.deepEqual([value.status,value.pricing.acceptedBy,value.pricing.acceptanceNote],['Approved','owner','Agreed on Telegram']);
});

test('the price locks once a job exists and the job takes the estimate',async t => {
  const { app,friend,quote,act } = await requested(t);
  await quote({ base:'cost',...cost,source:'Slicer',minutes:42 });
  await act(friend,'accept',{ version:1 });
  const print = (await act(app.owner,'convert')).value;
  assert.deepEqual([print.grams,print.ratePerKg,print.costs.total,print.source,print.minutes],[60,20,3,'Slicer',42]);
  await refused(quote({ base:'fixed',price:1 },1),409);
});

test('requesters cannot price requests or accept for someone else',async t => {
  const { app,friend,quote,act } = await requested(t);
  await refused(act(friend,'quote',{ previousVersion:0,base:'free' }),403);
  await refused(act(friend,'quote-preview',{ previousVersion:0,base:'free' }),403);
  await quote({ base:'fixed',price:12 });
  await refused(act(await app.signIn('guest'),'accept',{ version:1 }),404);
  await refused(act(friend,'accept',{ version:1,note:'x' }),400);
});

test('a guest accepts the quote with their tracking key',async t => {
  const app = await setup(t);
  const trackingKey = secret(),clientRequestId = randomUUID();
  await app.api('guest/requests',{ key:await app.link(),data:{ guestName:'Sam',name:'Hook',modelUrl:'https://example.test/hook',trackingKey,clientRequestId } });
  await app.api('requests/' + clientRequestId + '/quote',{ cookie:app.owner,data:{ previousVersion:0,base:'fixed',price:12,...cost } });
  const seen = (await app.api('guest/request',{ key:trackingKey })).value;
  assert.ok(!('estimatedCost' in seen.pricing));
  assert.equal((await app.api('guest/accept',{ key:trackingKey,data:{ version:1 } })).value.status,'Approved');
  await refused(app.api('guest/quote',{ key:trackingKey,data:{ previousVersion:1,base:'free' } }),404);
});

test('usual rates are saved without losing other settings',async t => {
  const app = await setup(t);
  const save = data => app.api('settings',{ cookie:app.owner,method:'PATCH',data });
  assert.equal((await save({ labourRate:12.5,electricityRate:0.32,printerWatts:150 })).status,200);
  const { value } = await save({ brand:'Bench' });
  assert.deepEqual([value.brand,value.labourRate,value.electricityRate,value.printerWatts],['Bench',12.5,0.32,150]);
});

test('existing quotes become fixed prices that can still be accepted',async t => {
  const { app,friend,path,act,id } = await requested(t);
  await app.restart(() => {
    const db = new DatabaseSync(join(app.root,'makerhub.sqlite'));
    db.exec(withoutAccountSecurity + 'DROP TABLE request_payments; DROP TABLE request_quotes; PRAGMA user_version=14');
    db.prepare("UPDATE requests SET status='Quoted',quote=12.5 WHERE id=?").run(id);
    db.close();
  });
  const seen = (await app.api(path,{ cookie:friend })).value;
  assert.deepEqual([seen.pricing.version,seen.pricing.total,seen.pricing.lines],[1,12.5,[{ label:'Price',amount:12.5 }]]);
  assert.equal((await act(friend,'accept',{ version:1 })).value.status,'Approved');
});
