import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { authenticator } from './fixtures/authenticator.mjs';
import { password, setup } from './fixtures/workshop.mjs';

const fresh = 'a-brand-new-password-2027';
const wrong = 'not-the-right-password';
const cookies = result => result.response.headers.getSetCookie().map(item => item.split(';')[0]).join('; ');

async function open(t,options = {}) {
  const app = await setup(t,{ host:'localhost',...options });
  const { api,owner } = app;
  const login = (username,word,headers) => api('session',{ data:{ username,password:word },headers });
  const status = async (cookie = owner) => (await api('security',{ cookie })).value;
  /** Asks for a challenge, answers it with the device and returns the server's reply. */
  async function exchange(path,reply,{ cookie,extra = {},headers } = {}) {
    const start = await api(path + '-options',{ cookie,data:{},headers });
    assert.equal(start.status,200,JSON.stringify(start.value));
    return api(path,{ cookie:[cookie,cookies(start)].filter(Boolean).join('; '),data:{ response:reply(start.value),...extra },headers });
  }
  async function addPasskey(device = authenticator(app.origin),cookie = owner) {
    const added = await exchange('security/passkey',options => device.create(options),{ cookie,extra:{ name:'Mac' } });
    assert.equal(added.status,201,JSON.stringify(added.value));
    return device;
  }
  const passkeySignIn = (device,changes,extra) => exchange('session/passkey',options => device.use(options,changes),{ extra });
  const makeCodes = async (cookie = owner) => {
    const made = await api('security/recovery-codes',{ cookie,data:{} });
    assert.equal(made.status,201,JSON.stringify(made.value));
    return made.value.codes;
  };
  const recover = (code,word = fresh,username = 'owner',headers) => api('session/recovery',{ data:{ username,code,password:word },headers });
  const later = () => app.db.prepare('UPDATE sessions SET confirmed=?').run(Date.now() - 11 * 60_000);
  return { ...app,login,status,exchange,addPasskey,passkeySignIn,makeCodes,recover,later };
}

test('a passkey signs in without a password',async t => {
  const { api,addPasskey,passkeySignIn,status } = await open(t);
  assert.equal((await api('session')).value.passkeys,false,'the sign-in page offers passkeys only once one exists');
  const device = await addPasskey();
  assert.equal((await api('session')).value.passkeys,true);
  const signed = await passkeySignIn(device);
  assert.equal(signed.status,200,JSON.stringify(signed.value));
  assert.deepEqual(signed.value.actor,{ username:'owner',role:'owner' });
  const cookie = signed.response.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await api('projects',{ cookie })).status,200);
  const [saved] = (await status()).passkeys;
  assert.deepEqual([saved.id,saved.name,Boolean(saved.lastUsedAt)],[device.id,'Mac',true]);
});

test('a passkey stays signed in for 30 days only when chosen',async t => {
  const { addPasskey,passkeySignIn } = await open(t);
  const device = await addPasskey();
  const age = async extra => Number(/Max-Age=(\d+)/.exec((await passkeySignIn(device,{},extra)).response.headers.getSetCookie()[0])[1]);
  assert.equal(await age({}),12 * 3600);
  assert.equal(await age({ remember:true }),30 * 86400);
});

test('a passkey reply is refused when it is forged, for another site, unverified or for someone else',async t => {
  const { origin,addPasskey,passkeySignIn } = await open(t);
  const device = await addPasskey();
  const stranger = authenticator(origin);
  const refused = async (reply,why) => {
    assert.equal(reply.status,401,why);
    assert.ok(!reply.response.headers.getSetCookie().some(item => /makerhub_session_[a-f0-9]+=[a-f0-9]{64}/.test(item)),why);
  };
  await refused(await passkeySignIn(stranger,{ userHandle:'b3duZXI' }),'a passkey nobody added');
  await refused(await passkeySignIn({ use:options => ({ ...stranger.use(options,{ userHandle:'b3duZXI' }),id:device.id,rawId:device.id }) }),'a signature from another device');
  await refused(await passkeySignIn(device,{ origin:'http://localhost.example' }),'a copy of the site');
  await refused(await passkeySignIn(device,{ host:'example.test' }),'another address');
  await refused(await passkeySignIn(device,{ verified:false }),'no Face ID, fingerprint or PIN');
  await refused(await passkeySignIn(device,{ userHandle:Buffer.from('someone-else').toString('base64url') }),'another account');
  assert.equal((await passkeySignIn(device)).status,200);
});

test('a passkey reply works once, in the browser that asked, and not after the counter goes back',async t => {
  const { api,addPasskey,passkeySignIn } = await open(t);
  const device = await addPasskey();
  const start = await api('session/passkey-options',{ data:{} });
  const data = { response:device.use(start.value,{ counter:5 }) };
  assert.equal((await api('session/passkey',{ data })).status,400,'another browser');
  assert.equal((await api('session/passkey',{ data,cookie:cookies(start) })).status,200);
  assert.equal((await api('session/passkey',{ data,cookie:cookies(start) })).status,400,'the same reply again');
  assert.equal((await passkeySignIn(device,{ counter:4 })).status,401,'a copied security key');
  assert.equal((await passkeySignIn(device,{ counter:6 })).status,200);
});

test('a challenge for one purpose cannot be used for another',async t => {
  const { api,owner,addPasskey } = await open(t);
  const device = await addPasskey();
  const start = await api('session/passkey-options',{ data:{} });
  const cookie = owner + '; ' + cookies(start);
  assert.equal((await api('security/confirm',{ cookie,data:{ response:device.use(start.value) } })).status,400);
});

test('a passkey can be removed and then stops working',async t => {
  const { api,owner,signIn,addPasskey,passkeySignIn,status } = await open(t);
  const device = await addPasskey();
  const friend = await signIn('friend');
  assert.equal((await api('security/passkey/' + device.id,{ cookie:friend,method:'DELETE' })).status,404,'not theirs to remove');
  assert.equal((await api('security/passkey/' + device.id,{ cookie:owner,method:'DELETE' })).status,200);
  assert.deepEqual((await status()).passkeys,[]);
  assert.equal((await passkeySignIn(device)).status,401);
});

test('the same device cannot be added twice',async t => {
  const { api,owner,addPasskey,exchange } = await open(t);
  const device = await addPasskey();
  const start = await api('security/passkey-options',{ cookie:owner,data:{} });
  assert.deepEqual(start.value.excludeCredentials.map(item => item.id),[device.id]);
  assert.equal((await exchange('security/passkey',options => device.create(options),{ cookie:owner,extra:{ name:'Mac' } })).status,409);
});

test('passkeys are switched off at a numeric address, where browsers refuse them',async t => {
  const { api,owner,status } = await open(t,{ host:'127.0.0.1' });
  assert.equal((await status()).passkeysAvailable,false);
  assert.equal((await api('security/passkey-options',{ cookie:owner,data:{} })).status,409);
  assert.equal((await api('session/passkey-options',{ data:{} })).status,409);
});

test('changing the password signs out every other device and keeps this one',async t => {
  const { api,owner,login,signIn } = await open(t);
  const other = await signIn('owner');
  assert.equal((await api('security/password',{ cookie:owner,data:{ password:'too-short' } })).status,400);
  assert.equal((await api('security/password',{ cookie:owner,data:{ password:fresh } })).status,200);
  assert.equal((await api('projects',{ cookie:owner })).status,200);
  assert.equal((await api('projects',{ cookie:other })).status,401);
  assert.equal((await login('owner',password)).status,401);
  assert.equal((await login('owner',fresh)).status,200);
  assert.equal((await login('friend',password)).status,200,'nobody else is affected');
});

test('ten minutes after signing in, changes to sign-in need a fresh confirmation',async t => {
  const { api,owner,exchange,addPasskey,later } = await open(t);
  const device = await addPasskey();
  const tries = () => Promise.all([
    api('security/password',{ cookie:owner,data:{ password:fresh } }),api('security/passkey-options',{ cookie:owner,data:{} }),
    api('security/recovery-codes',{ cookie:owner,data:{} }),api('security/passkey/' + device.id,{ cookie:owner,method:'DELETE' }),
  ]);
  later();
  for (const result of await tries()) assert.deepEqual([result.status,result.value.confirm],[403,true]);
  assert.equal((await api('projects',{ cookie:owner })).status,200,'the workshop itself stays open');
  assert.equal((await api('security/confirm',{ cookie:owner,data:{ password:wrong } })).status,403);
  assert.equal((await api('security/confirm',{ cookie:owner,data:{ password } })).status,200);
  assert.equal((await api('security/recovery-codes',{ cookie:owner,data:{} })).status,201);
  later();
  assert.equal((await exchange('security/confirm',options => device.use(options),{ cookie:owner })).status,200);
  assert.equal((await api('security/password',{ cookie:owner,data:{ password:fresh } })).status,200,'a passkey replaces a forgotten password');
});

test('a passkey only confirms its own account',async t => {
  const { signIn,exchange,addPasskey,later } = await open(t);
  const device = await addPasskey();
  const friend = await signIn('friend');
  later();
  assert.equal((await exchange('security/confirm',options => device.use(options),{ cookie:friend })).status,403);
});

test('guessing the password on the confirmation locks like the sign-in page',async t => {
  const { api,owner,login } = await open(t);
  for (let index = 0;index < 5;index += 1) assert.equal((await api('security/confirm',{ cookie:owner,data:{ password:wrong } })).status,403);
  assert.equal((await api('security/confirm',{ cookie:owner,data:{ password } })).status,429);
  assert.equal((await login('owner',password)).status,429);
});

test('a recovery code sets a new password once and signs out every device',async t => {
  const { api,owner,login,makeCodes,recover,status } = await open(t);
  const codes = await makeCodes();
  assert.equal(new Set(codes).size,8);
  for (const code of codes) assert.match(code,/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal((await status()).recoveryCodes,8);
  const typed = codes[0].toLowerCase().replaceAll('-',' ');
  assert.equal((await recover(typed,'short')).status,400);
  const reset = await recover(typed);
  assert.equal(reset.status,200,JSON.stringify(reset.value));
  assert.equal(reset.value.actor.username,'owner');
  const cookie = reset.response.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await status(cookie)).recoveryCodes,7);
  assert.equal((await api('projects',{ cookie:owner })).status,401);
  assert.equal((await login('owner',password)).status,401);
  assert.equal((await login('owner',fresh)).status,200);
  assert.equal((await recover(codes[0],'yet-another-password-2028')).status,401,'each code works once');
});

test('recovery codes are stored scrambled, belong to one account and are replaced by a new set',async t => {
  const { db,makeCodes,recover } = await open(t);
  const [old] = await makeCodes();
  const stored = JSON.stringify(db.prepare('SELECT * FROM recovery_codes').all());
  assert.ok(!stored.includes(old) && !stored.includes(old.replaceAll('-','')));
  assert.equal((await recover(old,fresh,'friend')).status,401);
  const [current] = await makeCodes();
  assert.equal((await recover(old)).status,401);
  assert.equal((await recover(current)).status,200);
});

test('wrong recovery codes and wrong passwords share one lockout',async t => {
  const { login,makeCodes,recover,addPasskey,passkeySignIn } = await open(t);
  const [code] = await makeCodes();
  const device = await addPasskey();
  for (let index = 0;index < 3;index += 1) assert.equal((await recover('0000-0000-0000-000' + index)).status,401);
  for (let index = 0;index < 2;index += 1) assert.equal((await login('owner',wrong)).status,401);
  assert.equal((await recover(code)).status,429);
  assert.equal((await login('owner',password)).status,429);
  assert.equal((await passkeySignIn(device)).status,200,'a passkey cannot be guessed, so it still works');
});

test('security settings need a signed-in account from the same site',async t => {
  const { api,owner } = await open(t);
  assert.equal((await api('security')).status,401);
  assert.equal((await api('security/password',{ data:{ password:fresh } })).status,401);
  assert.equal((await api('security/password',{ cookie:owner,data:{ password:fresh },headers:{ Origin:'https://example.test' } })).status,403);
});

test('the last-resort password command clears the account’s backup sign-in methods',async t => {
  const { root,db,addPasskey,makeCodes,signIn } = await open(t);
  await addPasskey();
  await makeCodes();
  await makeCodes(await signIn('friend'));
  db.exec("INSERT INTO recovery_emails SELECT id,username || '@example.test',id FROM accounts WHERE username IN ('owner','friend')");
  execFileSync(process.execPath,['server/admin.mjs','password','owner'],{ env:{ ...process.env,MAKERHUB_DATA_DIR:root } });
  const left = table => db.prepare('SELECT count(*) AS total FROM ' + table).get().total;
  assert.deepEqual([left('passkeys'),left('recovery_codes')],[0,8],'only the friend keeps theirs');
  assert.deepEqual(db.prepare('SELECT email FROM recovery_emails').all().map(row => row.email),['friend@example.test']);
});
