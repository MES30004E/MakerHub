import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { cookieHeader, createSession, currentActor, sessionLifetime, tokenHash } from './auth.mjs';
import { atomic } from './db.mjs';
import { HttpError, validate } from './domain.mjs';
import { remember } from './limits.mjs';

const callbackPath = '/api/google/callback';
const flowSeconds = 300;
const finishSeconds = 120;
const randomToken = () => randomBytes(32).toString('hex');
const sha256 = value => createHash('sha256').update(value);
const unavailable = () => new HttpError(404,'Google sign-in is unavailable.');
const expired = () => new HttpError(400,'This Google sign-in request expired. Try again.');
const unlinked = () => new HttpError(403,'This Google account is not connected to MakerHub.');
const format = z.strictObject({
  clientId:z.string().regex(/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/).max(240),
  clientSecret:z.string().regex(/^[a-zA-Z0-9_-]{8,240}$/),
});
const claimsFormat = z.object({
  iss:z.enum(['https://accounts.google.com','accounts.google.com']),
  aud:z.string(),
  azp:z.string().optional(),
  exp:z.number().int(),
  nonce:z.string(),
  sub:z.string().regex(/^[\x21-\x7e]{1,255}$/),
  email:z.email().max(254),
  email_verified:z.literal(true),
});
const startFormat = z.strictObject({ remember:z.boolean().optional() });

export function ownerGoogleConfig() {
  const path = process.env.MAKERHUB_GOOGLE_CONFIG;
  if (!path) return null;
  try {
    const [clientId,clientSecret,...extra] = readFileSync(path,'utf8').trimEnd().split('\n');
    if (extra.length) throw new Error();
    return googleProvider({ clientId,clientSecret });
  } catch {
    throw new Error('MakerHub could not read a valid Google sign-in configuration.');
  }
}

export function googleProvider(input,network = fetch) {
  const { clientId,clientSecret } = format.parse(input);
  function redirectUri(origin) { return new URL(callbackPath,origin).href; }
  return {
    clientId,
    authorise(origin,{ state,nonce,verifier }) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id:clientId,redirect_uri:redirectUri(origin),response_type:'code',scope:'openid email',
        state,nonce,code_challenge:sha256(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account',
      }).toString();
      return url.href;
    },
    async exchange(origin,code,{ nonce,verifier }) {
      let claims;
      try {
        const response = await network('https://oauth2.googleapis.com/token',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
          body:new URLSearchParams({
            code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri(origin),
            grant_type:'authorization_code',code_verifier:verifier,
          }),
        });
        if (!response.ok) throw new Error();
        // The ID token comes only from Google's fixed HTTPS token endpoint, as allowed for the server flow.
        const { id_token:token } = await response.json();
        if (typeof token !== 'string' || token.length > 16_384 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error();
        claims = claimsFormat.parse(JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8')));
      } catch {
        throw new HttpError(502,'Google could not confirm your sign-in. Try again.');
      }
      if (claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
          claims.exp <= Date.now()/1000 || claims.nonce !== nonce) throw expired();
      return { subject:claims.sub,email:claims.email };
    },
  };
}

/** Linking and signing in use separate, single-use flows bound to the browser that began them. */
export function ownerGoogle(db,address,provider,requireConfirmed) {
  const flows = new Map();
  const flowCookie = cookie => ({ ...cookie,name:cookie.name + '_google' });
  const lax = (value,seconds,cookie) => cookieHeader(value,seconds,flowCookie(cookie)).replace('SameSite=Strict','SameSite=Lax');
  const linkedAccount = subject => db.prepare(`SELECT g.link_id, a.id, a.username, a.role FROM owner_google g
    JOIN accounts a ON a.id=g.account_id AND a.role='owner' WHERE g.client_id=? AND g.subject=?`).get(provider.clientId,subject);
  const available = () => Boolean(provider && (address().protocol === 'https:' || address().hostname === 'localhost'));
  const saved = accountId => db.prepare('SELECT email, client_id FROM owner_google WHERE account_id=?').get(accountId);
  const offered = () => available() && Boolean(db.prepare(`SELECT 1 FROM owner_google g JOIN accounts a ON a.id=g.account_id
    WHERE a.role='owner' AND g.client_id=? LIMIT 1`).get(provider.clientId));
  function checkOwner(account) {
    if (account?.role !== 'owner' || account.requester) throw new HttpError(403,'Only a MakerHub owner can connect Google.');
  }
  function start(req,res,cookie,flow) {
    const old = tokenHash(req,flowCookie(cookie));
    flows.delete(old);
    const secret = randomToken();
    const state = randomToken();
    const nonce = randomToken();
    const verifier = randomBytes(32).toString('base64url');
    remember(flows,sha256(secret).digest('hex'),{ ...flow,state,nonce,verifier,expires:Date.now()+flowSeconds*1000 });
    res.setHeader('Set-Cookie',lax(secret,flowSeconds,cookie));
    return { url:provider.authorise(address(),{ state,nonce,verifier }) };
  }
  return {
    offered,
    overview(account) {
      if (account.role !== 'owner' || account.requester) return undefined;
      const link = saved(account.id);
      if (available() || link) return { available:available(),email:link?.email ?? null,active:Boolean(link && available() && link.client_id === provider.clientId) };
    },
    beginSignIn(req,res,cookie,input) {
      if (!offered()) throw unavailable();
      if (currentActor(db,req,cookie)) throw new HttpError(409,'Sign out of MakerHub before changing accounts.');
      const { remember } = validate(startFormat,input);
      return start(req,res,cookie,{ remember,landing:'/#google-sign-in' });
    },
    beginLink(req,res,cookie,account,workspace) {
      checkOwner(account);
      if (!available()) throw unavailable();
      requireConfirmed(req,cookie);
      if (saved(account.id)) throw new HttpError(409,'Disconnect your current Google account first.');
      const landing = '/' + (workspace ? '?' + new URLSearchParams({ workspace }) : '') + '#google-link';
      return start(req,res,cookie,{ session:tokenHash(req,cookie),accountId:account.id,landing });
    },
    async callback(req,res,cookie,params) {
      if (!available()) throw unavailable();
      const key = tokenHash(req,flowCookie(cookie));
      const flow = flows.get(key);
      const states = params.getAll('state');
      if (!flow?.state || flow.expires <= Date.now() || states.length !== 1 || states[0] !== flow.state) {
        return '/#google-sign-in?error=1';
      }
      flows.delete(key);
      if (params.get('error') === 'access_denied') {
        res.setHeader('Set-Cookie',lax('',0,cookie));
        return flow.landing + '?error=declined';
      }
      try {
        const codes = params.getAll('code');
        if (params.has('error') || codes.length !== 1 || !codes[0] || codes[0].length > 2048) throw expired();
        const identity = await provider.exchange(address(),codes[0],flow);
        if (flow.expires <= Date.now()) throw expired();
        const linkId = flow.session ? null : linkedAccount(identity.subject)?.link_id;
        if (!linkId && !flow.session) throw unlinked();
        const secret = randomToken();
        remember(flows,sha256(secret).digest('hex'),{
          session:flow.session,accountId:flow.accountId,remember:flow.remember,identity,linkId,expires:Date.now()+finishSeconds*1000,
        });
        res.setHeader('Set-Cookie',lax(secret,finishSeconds,cookie));
        return flow.landing;
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        res.setHeader('Set-Cookie',lax('',0,cookie));
        return flow.landing + '?error=' + (error.status === 403 ? 'unlinked' : '1');
      }
    },
    finish(req,res,cookie) {
      if (!available()) throw unavailable();
      const key = tokenHash(req,flowCookie(cookie));
      const flow = flows.get(key);
      if (!flow?.identity || flow.expires <= Date.now()) throw expired();
      flows.delete(key);
      res.setHeader('Set-Cookie',lax('',0,cookie));
      const header = atomic(db,() => {
        const account = currentActor(db,req,cookie);
        if (flow.session) {
          checkOwner(account);
          if (flow.session !== tokenHash(req,cookie) || flow.accountId !== account.id) throw expired();
          requireConfirmed(req,cookie);
          if (saved(account.id) || linkedAccount(flow.identity.subject)) throw new HttpError(409,'That Google account or this MakerHub account is already connected.');
          db.prepare('INSERT INTO owner_google VALUES (?,?,?,?,?)')
            .run(account.id,randomUUID(),provider.clientId,flow.identity.subject,flow.identity.email);
          return null;
        }
        if (account) throw new HttpError(409,'Sign out of MakerHub before changing accounts.');
        const link = linkedAccount(flow.identity.subject);
        if (!link || link.link_id !== flow.linkId) throw unlinked();
        return createSession(db,req,cookie,link.id,sessionLifetime(flow.remember));
      });
      if (header) res.setHeader('Set-Cookie',[header,lax('',0,cookie)]);
      return { linked:!header };
    },
    disconnect(req,cookie,account) {
      checkOwner(account);
      requireConfirmed(req,cookie);
      db.prepare('DELETE FROM owner_google WHERE account_id=?').run(account.id);
    },
  };
}
