import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fixtureGoogle, googleCode, email } from './fixtures/google/provider.mjs';
import { setup, password } from './fixtures/workshop.mjs';

const firstCookie = result => result.response.headers.getSetCookie()[0]?.split(';')[0];

async function open(t,options = {}) {
  const app = await setup(t,{ host:'localhost',google:fixtureGoogle(),...options });
  const { api,origin,owner } = app;
  const connect = (cookie = owner) => api('security/google',{ cookie,data:{} });
  const start = (remember = false) => api('session/google',{ data:{ remember } });
  const disconnect = (cookie = owner) => api('security/google',{ method:'DELETE',cookie });
  async function callback(began,{ claims, code, state, cookie = firstCookie(began) } = {}) {
    const params = new URL(began.value.url).searchParams;
    const target = new URL(params.get('redirect_uri'));
    target.search = new URLSearchParams({ state:state ?? params.get('state'),code:code ?? googleCode(began.value.url,claims) });
    assert.equal(target.origin,origin);
    const response = await fetch(target,{ redirect:'manual',headers:{ Connection:'close',...(cookie && { Cookie:cookie }) } });
    assert.equal(response.status,303);
    return { response,route:response.headers.get('Location') };
  }
  const finish = (returned,session) => api('google/finish',{ cookie:[firstCookie(returned),session].filter(Boolean).join('; '),data:{} });
  async function link() {
    const began = await connect();
    assert.equal(began.status,200);
    const result = await finish(await callback(began),owner);
    assert.equal(result.status,200);
  }
  return { ...app,connect,start,callback,finish,link,disconnect };
}

test('the owner connects Google and signs in with a fresh Strict session',async t => {
  const { api,owner,connect,start,callback,finish,disconnect } = await open(t);
  assert.equal((await api('session')).value.google,false);
  assert.equal((await start()).status,404);
  const began = await connect();
  assert.equal(began.status,200);
  assert.match(began.response.headers.getSetCookie()[0],/HttpOnly; SameSite=Lax/);
  const provider = new URL(began.value.url);
  assert.equal(provider.origin,'https://accounts.google.com');
  assert.equal(provider.searchParams.get('scope'),'openid email');
  assert.equal(provider.searchParams.get('code_challenge_method'),'S256');
  assert.equal(provider.searchParams.has('client_secret'),false);
  const returned = await callback(began);
  assert.equal(returned.route,'/#google-link');
  assert.equal((await api('session',{ cookie:firstCookie(returned) })).value.actor,null);
  assert.deepEqual((await finish(returned,owner)).value,{ linked:true });
  assert.deepEqual((await api('security',{ cookie:owner })).value.google,{ email,available:true,active:true });
  assert.equal((await api('session')).value.google,true);

  for (const remember of [true,false]) {
    const signed = await finish(await callback(await start(remember),{ claims:{ email:'new-address@example.test' } }));
    assert.deepEqual(signed.value,{ linked:false });
    assert.match(signed.response.headers.getSetCookie()[0],new RegExp('Max-Age=' + (remember ? 2592000 : 43200) + '; HttpOnly; SameSite=Strict'));
    assert.equal((await api('projects',{ cookie:firstCookie(signed) })).status,200);
  }
  assert.equal((await disconnect()).status,200);
  assert.equal((await api('session')).value.google,false);
});

test('linking needs a confirmed owner and the exact session that began it',async t => {
  const { db,api,owner,signIn,connect,callback,finish } = await open(t);
  assert.equal((await connect(await signIn('friend'))).status,403);
  assert.equal((await api('security/google',{ data:{} })).status,401);
  db.prepare('UPDATE sessions SET confirmed=0').run();
  const stale = await connect();
  assert.equal(stale.status,403);
  assert.equal(stale.value.confirm,true);
  assert.equal((await api('security/confirm',{ cookie:owner,data:{ password } })).status,200);
  const otherSession = await signIn('owner');
  const begun = await connect();
  assert.equal((await finish(await callback(begun),otherSession)).status,400);
  const returned = await callback(await connect());
  db.prepare('UPDATE sessions SET confirmed=0').run();
  assert.equal((await finish(returned,owner)).value.confirm,true);
  assert.equal((await api('security',{ cookie:owner })).value.google.email,null);
});

test('the callback and the finish need their own cookies and each works once',async t => {
  const { api,owner,callback,connect,finish } = await open(t);
  const began = await connect();
  assert.match((await callback(began,{ cookie:null })).route,/error=/);
  assert.match((await callback(began,{ state:'wrong' })).route,/error=/);
  const returned = await callback(began);
  assert.match((await callback(began)).route,/error=/);
  assert.equal((await api('google/finish',{ cookie:owner,data:{} })).status,400);
  assert.equal((await api('google/finish',{ cookie:owner+'; '+firstCookie(returned),data:{},headers:{ Origin:'https://elsewhere.example' } })).status,403);
  assert.equal((await finish(returned,owner)).status,200);
  assert.equal((await finish(returned,owner)).status,400);
});

test('the token must match Google, this client and this request, and email cannot select an owner',async t => {
  const { callback,finish,link,start,owner,api } = await open(t);
  await link();
  for (const claims of [{ iss:'https://elsewhere.example' },{ aud:'another-client' },{ azp:'another-client' },
    { exp:1 },{ nonce:'another-request' },{ email_verified:false },{ sub:'another-person',email }]) {
    const returned = await callback(await start(),{ claims });
    assert.match(returned.route,/error=/,JSON.stringify(claims));
    assert.match(returned.response.headers.getSetCookie()[0],/Max-Age=0/);
  }
  const returned = await callback(await start());
  assert.equal((await finish(returned,owner)).status,409);
  assert.equal((await api('session',{ cookie:owner })).value.actor.username,'owner');
});

test('password reset from the terminal clears the link and stops a pending sign-in',async t => {
  const { root,api,link,start,callback,finish } = await open(t);
  await link();
  const returned = await callback(await start());
  execFileSync(process.execPath,['server/admin.mjs','password','owner'],{ env:{ ...process.env,MAKERHUB_DATA_DIR:root } });
  assert.equal((await api('session')).value.google,false);
  assert.equal((await finish(returned)).status,403);
});

test('Google stays off without configuration or on a numeric HTTP address',async t => {
  for (const options of [{ google:null },{ host:'127.0.0.1' }]) {
    const { api,owner,connect } = await open(t,options);
    assert.equal((await api('session')).value.google,false);
    assert.equal((await api('security',{ cookie:owner })).value.google,undefined);
    assert.equal((await connect()).status,404);
  }
});
