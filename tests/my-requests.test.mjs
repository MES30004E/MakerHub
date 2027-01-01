import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { secret, setup } from './fixtures/workshop.mjs';

async function friends(t,options) {
  const app = await setup(t,options),key = await app.link();
  const send = async (name,deviceKey,guestName = 'Sam') => {
    const data = { guestName,name,modelUrl:'https://example.test/hook',clientRequestId:randomUUID(),trackingKey:secret(),...(deviceKey && { deviceKey }) };
    const result = await app.api('guest/requests',{ key,data });
    assert.equal(result.status,201,JSON.stringify(result.value));
    return { id:data.clientRequestId,track:data.trackingKey };
  };
  const mine = async device => { const { status,value } = await app.api('guest/mine',{ key:device });return status === 200 ? value.requests.map(row => row.name).sort() : status; };
  const pin = (device,name,code) => app.api('guest/pin',{ key:device,data:{ name,pin:code } });
  const signIn = (device,name,code,link = key) => app.api('guest/sign-in',{ key:link,data:{ name,pin:code,deviceKey:device } });
  return { app,key,send,mine,pin,signIn };
}

test('a device lists every request sent from it and opens each one',async t => {
  const { app,send } = await friends(t);
  const device = secret(),hook = await send('Hook',device),shelf = await send('Shelf',device),other = await send('Private',secret(),'Alex');
  await app.api('requests/' + shelf.id + '/review',{ cookie:app.owner,data:{ status:'Awaiting clarification',message:'Which colour?' } });
  const list = (await app.api('guest/mine',{ key:device })).value;
  assert.deepEqual(list.requests.map(row => [row.name,row.status]),[['Shelf','Awaiting clarification'],['Hook','Submitted']],'the latest change is first');
  assert.deepEqual([list.workshop,list.pin],['Personal workshop',false]);
  assert.ok(!JSON.stringify(list).includes('Private'));
  const open = id => app.api('guest/request?request=' + id,{ key:device });
  assert.equal((await open(shelf.id)).value.messages[0].message,'Which colour?');
  assert.equal((await app.api('guest/message?request=' + shelf.id,{ key:device,data:{ message:'Blue' } })).status,201);
  assert.equal((await open(other.id)).status,404);
  assert.equal((await open(randomUUID())).status,404);
  assert.equal((await app.api('guest/request',{ key:device })).status,404,'a device key is not a tracking link');
  for (const key of [secret(),'nonsense',undefined,hook.track]) assert.equal((await app.api('guest/mine',{ key })).status,404);
});

test('a tracking link adds one earlier request to the list',async t => {
  const { app,send,mine } = await friends(t);
  const device = secret(),old = await send('Old hook'),other = await send('Private');
  const follow = trackingKey => app.api('guest/follow',{ key:device,data:{ trackingKey } });
  assert.equal(await mine(device),404);
  assert.equal((await follow(secret())).status,404);
  assert.equal(await mine(device),404,'a wrong link creates nothing');
  assert.equal((await follow(old.track)).status,200);
  assert.equal((await follow(old.track)).status,200);
  assert.deepEqual(await mine(device),['Old hook']);
  assert.equal((await app.api('guest/request',{ key:old.track })).status,200,'the link itself still works');
  assert.equal((await app.api('guest/request?request=' + other.id,{ key:device })).status,404);
});

test('a name and PIN open the same list on another device',async t => {
  const { app,send,mine,pin,signIn } = await friends(t);
  const laptop = secret(),phone = secret();
  await send('Hook',laptop);
  for (const code of ['12345','123456','987654','111111','121212','abcdef']) assert.equal((await pin(laptop,'Sam',code)).status,400,code);
  assert.equal((await pin(secret(),'Sam','493817')).status,404);
  assert.equal((await pin(laptop,'  Sam  Lee ','493817')).status,200);
  assert.deepEqual([(await app.api('guest/mine',{ key:laptop })).value.pin,(await app.api('guest/mine',{ key:laptop })).value.name],[true,'Sam Lee']);
  await send('Shelf',phone);
  assert.equal((await signIn(phone,'Sam Lee','493818',null)).status,403);
  assert.equal((await signIn(phone,'sam lee','493817',secret())).status,404,'an invalid link is still rejected');
  assert.equal((await signIn(phone,'sam LEE','493817',null)).status,200);
  assert.deepEqual(await mine(phone),['Hook','Shelf'],'what the phone already had joins the list');
  assert.deepEqual(await mine(laptop),['Hook','Shelf']);
  const taken = await send('Clip',secret(),'Sam Lee').then(() => secret());
  await send('Clip two',taken);
  assert.equal((await pin(taken,'SAM lee','604928')).status,409);
  await app.restart();
  assert.deepEqual(await mine(phone),['Hook','Shelf']);
  assert.equal((await app.api('guest/forget',{ key:phone,data:{} })).status,200);
  assert.equal(await mine(phone),404);
  assert.deepEqual(await mine(laptop),['Hook','Shelf']);
  await app.api('workspaces/personal/guest-link',{ cookie:app.owner,data:{ enabled:false } });
  assert.equal((await signIn(phone,'Sam Lee','493817',null)).status,200,'friends can track even while submissions are turned off');
  assert.ok(!JSON.stringify(app.db.prepare('SELECT * FROM guest_people').all()).includes('493817'));
});

test('two people sharing a device do not mix their lists',async t => {
  const { send,mine,pin,signIn } = await friends(t);
  const shared = secret(),alex = secret();
  await send('Sam hook',shared);
  await pin(shared,'Sam','493817');
  await send('Alex shelf',alex,'Alex');
  await pin(alex,'Alex','604928');
  assert.equal((await signIn(shared,'Alex','604928')).status,200);
  assert.deepEqual(await mine(shared),['Alex shelf']);
  assert.deepEqual(await mine(alex),['Alex shelf']);
});

test('a compact PIN link signs in to only its own list and expires when the workshop link is replaced',async t => {
  const { app,key,send,mine,pin,signIn } = await friends(t);
  const laptop = secret(),phone = secret(),other = secret();
  await send('Hook',laptop);
  await send('Shelf',phone);
  await send('Private',other,'Alex');
  const { value:{ signInKey } } = await pin(laptop,'Sam','493817');
  assert.match(signInKey,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await app.api('guest/mine',{ key:laptop })).value.signInKey,signInKey);
  assert.equal((await pin(other,'Alex','604928')).status,200);
  assert.equal((await app.api('guest/form',{ key:signInKey })).status,404);
  assert.equal(await mine(signInKey),404);
  assert.equal((await signIn(phone,'Alex','604928',signInKey)).status,403);
  assert.equal((await signIn(phone,'Sam','493818',signInKey)).status,403);
  assert.equal((await signIn(phone,'Sam','493817',signInKey)).status,200);
  assert.deepEqual(await mine(phone),['Hook','Shelf']);
  assert.deepEqual(await mine(laptop),['Hook','Shelf']);
  assert.notEqual(await app.link(),key);
  assert.notEqual((await app.api('guest/mine',{ key:laptop })).value.signInKey,signInKey);
  assert.equal((await signIn(secret(),'Sam','493817',signInKey)).status,403);
});

test('guessing a PIN locks that name, from any address',async t => {
  const { app,key,send,pin } = await friends(t,{ trustProxy:true });
  const device = secret();
  await send('Hook',device);
  const { value:{ signInKey } } = await pin(device,'Sam','493817');
  const attempt = (code,address,link = key) => app.api('guest/sign-in',{ key:link,data:{ name:'Sam',pin:code,deviceKey:secret() },headers:{ 'X-Forwarded-For':address } });
  for (let turn = 0;turn < 5;turn++) assert.equal((await attempt('500000','203.0.113.' + turn,'A'.repeat(43))).status,403);
  assert.equal((await attempt('493817','203.0.113.98',signInKey)).status,200,'invalid links do not lock the name');
  const waysToSignIn = [null,signInKey,key];
  for (let turn = 0;turn < 5;turn++) assert.equal((await attempt('50000' + turn,'203.0.113.' + turn,waysToSignIn[turn % waysToSignIn.length])).status,403);
  const locked = await attempt('493817','203.0.113.99');
  assert.equal(locked.status,429);
  assert.match(locked.value.error,/PIN/);
  assert.ok(Number(locked.response.headers.get('retry-after')) > 0);
  assert.equal((await app.api('guest/mine',{ key:device })).status,200,'devices already set up keep working');
  assert.equal((await app.api('session',{ data:{ username:'owner',password:'synthetic-test-password-2026' } })).status,200,'the owner can still sign in');
});
