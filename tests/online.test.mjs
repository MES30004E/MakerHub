import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientKey, requestLimit, signInLock } from '../server/limits.mjs';
import { listenConfig } from '../server/config.mjs';
import { createApp } from '../server/app.mjs';
import { password, secret, setup } from './fixtures/workshop.mjs';

const from = (remoteAddress,forwarded) => ({ socket:{ remoteAddress },headers:forwarded === undefined ? {} : { 'x-forwarded-for':forwarded } });
const visitor = address => ({ 'X-Forwarded-For':address });
const wrong = 'not-the-right-password';

test('a visitor address comes from the web server in front only when that is switched on',() => {
  assert.equal(clientKey(from('127.0.0.1','203.0.113.7'),true),'203.0.113.7');
  assert.equal(clientKey(from('::1','203.0.113.7'),true),'203.0.113.7');
  assert.equal(clientKey(from('::ffff:127.0.0.1','203.0.113.7'),true),'203.0.113.7');
  assert.equal(clientKey(from('127.0.0.1','203.0.113.7'),false),'127.0.0.1');
  assert.equal(clientKey(from('198.51.100.4','203.0.113.7'),true),'198.51.100.4','only a web server on this computer is believed');
});

test('a visitor cannot choose their own address',() => {
  assert.equal(clientKey(from('127.0.0.1','10.0.0.1, 203.0.113.7'),true),'203.0.113.7','the last entry is the one the web server added');
  assert.equal(clientKey(from('127.0.0.1','nonsense'),true),'127.0.0.1');
  assert.equal(clientKey(from('127.0.0.1',''),true),'127.0.0.1');
});

test('one IPv6 home network counts as one visitor',() => {
  const home = clientKey(from('127.0.0.1','2001:db8:1:2:aaaa::1'),true);
  assert.equal(home,'2001:db8:1:2::/64');
  assert.equal(clientKey(from('127.0.0.1','2001:0DB8:0001:0002:ffff:1:2:3'),true),home);
  assert.notEqual(clientKey(from('127.0.0.1','2001:db8:1:3::1'),true),home);
  assert.equal(clientKey(from('127.0.0.1','::ffff:203.0.113.7'),true),'203.0.113.7');
});

test('a crowd of addresses cannot use up the limits for everyone else',() => {
  const limit = requestLimit();
  for (let index = 0;index < 12_000;index += 1) limit('guest:' + index,1);
  assert.doesNotThrow(() => limit('guest:newcomer',1));
  assert.throws(() => limit('guest:newcomer',1),error => error.status === 429);
});

test('five wrong passwords lock sign-in for that address for 15 minutes',() => {
  let time = 1_000_000;
  const lock = signInLock(() => time);
  for (let index = 0;index < 5;index += 1) { lock.check('home');lock.failed('home'); }
  assert.throws(() => lock.check('home'),error => error.status === 429 && error.retryAfter === 900 && /15 minutes/.test(error.message));
  assert.doesNotThrow(() => lock.check('elsewhere'));
  time += 14 * 60_000;
  assert.throws(() => lock.check('home'),/1 minute\b/);
  time += 60_000;
  assert.doesNotThrow(() => lock.check('home'));
});

test('a correct password clears earlier mistakes',() => {
  const lock = signInLock(() => 0);
  for (let index = 0;index < 4;index += 1) lock.failed('home');
  lock.passed('home');
  for (let index = 0;index < 4;index += 1) lock.failed('home');
  assert.doesNotThrow(() => lock.check('home'));
});

test('a locked address is refused even with the right password, and nobody else is',async t => {
  const { api,owner } = await setup(t,{ trustProxy:true });
  const attempt = (address,username,secretWord) => api('session',{ data:{ username,password:secretWord },headers:visitor(address) });
  const stranger = '2001:db8:bad:1::1';
  for (const username of ['owner','owner','friend','nobody','owner']) assert.equal((await attempt(stranger,username,wrong)).status,401);
  const locked = await attempt('2001:db8:bad:1::2','owner',password);
  assert.equal(locked.status,429);
  assert.match(locked.value.error,/minutes/);
  assert.ok(Number(locked.response.headers.get('retry-after')) > 800);
  assert.equal((await attempt('2001:db8:900d:1::1','owner',password)).status,200);
  assert.equal((await api('projects',{ cookie:owner,headers:visitor(stranger) })).status,200,'a device that is signed in keeps working');
});

test('friends behind the web server each get their own request limit',async t => {
  const { api,link } = await setup(t,{ trustProxy:true });
  const key = await link();
  const send = address => api('guest/requests',{ key,headers:visitor(address),data:{} });
  for (let index = 0;index < 6;index += 1) assert.equal((await send('203.0.113.1')).status,400);
  assert.equal((await send('203.0.113.1')).status,429);
  assert.equal((await send('203.0.113.2')).status,400);
});

test('an invented visitor address is ignored when nothing is in front of MakerHub',async t => {
  const { api } = await setup(t);
  for (let index = 0;index < 5;index += 1) {
    assert.equal((await api('session',{ data:{ username:'owner',password:wrong },headers:visitor('203.0.113.' + index) })).status,401);
  }
  assert.equal((await api('session',{ data:{ username:'owner',password },headers:visitor('203.0.113.99') })).status,429);
});

test('staying signed in lasts 30 days and is only used when chosen',async t => {
  const { api } = await setup(t);
  const age = async data => {
    const result = await api('session',{ data:{ username:'owner',password,...data } });
    assert.equal(result.status,200);
    return Number(/Max-Age=(\d+)/.exec(result.response.headers.getSetCookie()[0])[1]);
  };
  assert.equal(await age({}),12 * 3600);
  assert.equal(await age({ remember:false }),12 * 3600);
  assert.equal(await age({ remember:true }),30 * 86400);
});

test('the web server in front is only trusted with a private listening address',() => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env,{ MAKERHUB_TRUST_PROXY:'true',MAKERHUB_ORIGIN:'https://workshop.example' });
    delete process.env.MAKERHUB_HOST;
    assert.equal(listenConfig().trustProxy,true);
    process.env.MAKERHUB_HOST = '0.0.0.0';
    assert.throws(() => listenConfig(),/127\.0\.0\.1/);
    delete process.env.MAKERHUB_TRUST_PROXY;
    assert.equal(listenConfig().trustProxy,false);
  } finally { process.env = saved; }
});

test('a replaced password works, the old one stops and every device is signed out',async t => {
  const workshop = await setup(t);
  let printed;
  await workshop.restart(() => {
    printed = execFileSync(process.execPath,['server/admin.mjs','password','owner'],{ env:{ ...process.env,MAKERHUB_DATA_DIR:workshop.root },encoding:'utf8' });
  });
  const replacement = /Generated password (\S+)/.exec(printed)[1];
  assert.equal((await workshop.api('projects',{ cookie:workshop.owner })).status,401);
  assert.equal((await workshop.api('session',{ data:{ username:'owner',password } })).status,401);
  assert.equal((await workshop.api('session',{ data:{ username:'owner',password:replacement } })).status,200);
  assert.equal((await workshop.api('session',{ data:{ username:'friend',password } })).status,200,'other accounts are unchanged');
});

test('replacing the password of an unknown account fails',async t => {
  const root = mkdtempSync(join(tmpdir(),'makerhub-online-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  await createApp({ root,origin:'http://127.0.0.1:0' }).close();
  assert.throws(() => execFileSync(process.execPath,['server/admin.mjs','password',secret().slice(0,12)],
    { env:{ ...process.env,MAKERHUB_DATA_DIR:root },stdio:'pipe' }),/No account has that username/);
});

test('the container build receives every shared file the website uses',() => {
  const allowed = readFileSync('.dockerignore','utf8').split('\n');
  assert.ok(allowed.includes('!shared/**'),'listing files one by one breaks the build when one is added');
});

test('slow phone uploads and idle connections survive behind the web server',async t => {
  const { api } = await setup(t,{ trustProxy:true });
  const { response } = await api('health',{ headers:{ Connection:'keep-alive' } });
  assert.match(response.headers.get('keep-alive') ?? '',/timeout=125/,'longer than the two minutes the web server keeps a connection');
});

test('large uploads get ten minutes, not thirty seconds',t => {
  const root = mkdtempSync(join(tmpdir(),'makerhub-online-'));
  const app = createApp({ root,origin:'http://127.0.0.1:0' });
  t.after(async () => { await app.close();rmSync(root,{ recursive:true,force:true }); });
  assert.equal(app.requestTimeout,600_000);
});
