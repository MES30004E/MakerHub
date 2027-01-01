import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { secret, setup } from './fixtures/workshop.mjs';

async function start(t,options) {
  const sockets = [];
  // Registered first, so a failing test lets go of its connections before the app waits for them.
  t.after(() => { for (const socket of sockets) socket.destroy(); });
  const app = await setup(t,options);
  /** Sends the start of a request by hand, so the rest can arrive late or never. */
  function begin(path,{ method = 'POST',type = 'application/json',length = 50,headers = {},first = '{' } = {}) {
    const { port,host } = new URL(app.origin);
    const socket = connect(Number(port),'127.0.0.1');
    sockets.push(socket);
    const sent = { socket,reply:'',closed:new Promise(done => socket.once('close',() => done(true))) };
    socket.on('error',() => {}).on('data',chunk => { sent.reply += chunk; });
    const lines = { Host:host,Origin:app.origin,'Content-Type':type,'Content-Length':length,...headers };
    socket.write(method + ' ' + path + ' HTTP/1.1\r\n' + Object.entries(lines).map(([name,value]) => name + ': ' + value + '\r\n').join('') + '\r\n' + first);
    return sent;
  }
  return { app,begin };
}
const closesWithin = (sent,time) => Promise.race([sent.closed,wait(time,false)]);

async function tracked(app) {
  const key = await app.link(),trackingKey = secret();
  const data = { guestName:'Sam',name:'Hook',modelUrl:'https://example.test/hook',clientRequestId:randomUUID(),trackingKey };
  assert.equal((await app.api('guest/requests',{ key,data })).status,201);
  return trackingKey;
}

test('a request that stops half way gives its connection back',async t => {
  const { begin } = await start(t,{ patience:300 });
  const cases = {
    'a small form':begin('/api/session'),
    'a request already refused':begin('/api/files'),
    'a page asked for with a body':begin('/',{ method:'GET' }),
  };
  for (const [name,sent] of Object.entries(cases)) assert.equal(await closesWithin(sent,2500),true,name);
});

test('a slow upload finishes as long as it keeps moving',async t => {
  const { app,begin } = await start(t,{ patience:400 });
  const key = await tracked(app),text = 'solid hook\nendsolid hook\n';
  const sent = begin('/api/guest/files?name=hook.stl',{ type:'application/octet-stream',length:text.length,headers:{ 'X-Guest-Key':key,Connection:'close' },first:text.slice(0,4) });
  for (let at = 4;at < text.length;at += 4) { await wait(150);sent.socket.write(text.slice(at,at + 4)); }
  assert.equal(await closesWithin(sent,2500),true);
  assert.match(sent.reply,/^HTTP\/1\.1 201 /);
});

test('uploads that stall make room for other friends',async t => {
  const { app,begin } = await start(t,{ patience:400 });
  const key = await tracked(app);
  const upload = () => app.api('guest/files?name=hook.stl',{ key,raw:'solid hook\nendsolid hook\n' });
  const stalled = [1,2].map(() => begin('/api/guest/files?name=hook.stl',{ type:'application/octet-stream',headers:{ 'X-Guest-Key':key },first:'s' }));
  await wait(150);
  assert.equal((await upload()).status,429);
  for (const sent of stalled) assert.equal(await closesWithin(sent,2500),true);
  assert.equal((await upload()).status,201);
});

test('one visitor cannot hold every connection',async t => {
  const { app,begin } = await start(t,{ trustProxy:true });
  const from = address => ({ 'X-Forwarded-For':address });
  const held = Array.from({ length:30 },(_,index) => begin(index % 2 ? '/api/session' : '/api/files',{ headers:from('203.0.113.7') }));
  await wait(400);
  const refused = held.filter(({ reply }) => reply.startsWith('HTTP/1.1 429 '));
  assert.equal(refused.length,20);
  for (const sent of refused) assert.equal(await closesWithin(sent,1000),true,'a refused request is not kept open');
  assert.equal((await app.api('session',{ data:{ username:'owner',password:'wrong' },headers:from('198.51.100.4') })).status,401,'another visitor is answered');
  for (const { socket } of held) socket.destroy();
  await wait(100);
  assert.equal((await app.api('session',{ data:{ username:'owner',password:'wrong' },headers:from('203.0.113.7') })).status,401,'the places come back');
});
