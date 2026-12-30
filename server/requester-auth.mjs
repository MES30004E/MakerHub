import { randomBytes, randomUUID } from 'node:crypto';
import { GoTrueClient } from '@supabase/auth-js';
import { z } from 'zod';
import { atomic } from './db.mjs';
import { HttpError, uuid, validate } from './domain.mjs';
import { digest } from './files.mjs';
import { workshopAccess } from './workshops.mjs';

const unavailable = 'Requester sign-in is temporarily unavailable.';
const invalidInvite = 'Use a current invitation for this email address.';
const token = z.string().regex(/^[a-f0-9]{64}$/);
const emailField = z.email().max(254).trim().toLowerCase();
const newPassword = z.string().min(14).max(72);
const code = z.string().regex(/^\d{6,10}$/);
const credentials = z.strictObject({ email:emailField,password:z.string().min(1).max(256),invite:token.optional() });
const registration = credentials.extend({ password:newPassword,invite:token });
const verification = z.strictObject({ email:emailField,code,invite:token.optional() });
const recovery = z.strictObject({ email:emailField });
const reset = recovery.extend({ code,password:newPassword });
const external = z.enum(['google','apple']);
const localHosts = new Set(['127.0.0.1','localhost','[::1]']);
const verifiedUser = z.object({ id:uuid,email:emailField,email_confirmed_at:z.iso.datetime({ offset:true }),is_anonymous:z.literal(false).optional() });
const inactive = { configured:false,available:false,email:false,signup:false,google:false,apple:false };

export function requesterAuthConfig() {
  if (!process.env.MAKERHUB_TEST_AUTH_URL) return null;
  return {
    url:process.env.MAKERHUB_TEST_AUTH_URL,
    key:process.env.MAKERHUB_TEST_AUTH_KEY,
    google:process.env.MAKERHUB_TEST_AUTH_GOOGLE === 'true',
    apple:process.env.MAKERHUB_TEST_AUTH_APPLE === 'true',
  };
}

function publicKey(key) {
  if (typeof key !== 'string' || key.length > 4096) return false;
  if (/^sb_publishable_[a-z0-9_-]+$/i.test(key)) return true;
  try {
    const parts = key.split('.');
    return parts.length === 3 && JSON.parse(Buffer.from(parts[1],'base64url')).role === 'anon';
  } catch { return false; }
}

function authError(error,fallback) {
  if (!error) return;
  if (error.status === 429) throw new HttpError(429,'Please wait before trying again.');
  if (!error.status || error.status >= 500) throw new HttpError(503,unavailable);
  throw new HttpError(401,fallback);
}

export function authProvider(config,appOrigin) {
  if (!config) return null;
  let base;
  try { base = new URL(config.url); } catch { return null; }
  if (!localHosts.has(base.hostname) || !localHosts.has(appOrigin.hostname) || !['http:','https:'].includes(base.protocol) ||
      base.username || base.password || base.pathname !== '/' || base.search || base.hash || !publicKey(config.key)) return null;
  const url = new URL('/auth/v1',base).href;
  const headers = { apikey:config.key };
  const network = (input,init) => fetch(input,{ ...init,redirect:'error',signal:AbortSignal.timeout(5000) });
  function client(storage,flowType = 'implicit') {
    return new GoTrueClient({
      url,headers,fetch:network,flowType,storageKey:'makerhub-requester',
      autoRefreshToken:false,detectSessionInUrl:false,persistSession:Boolean(storage),storage,
    });
  }
  async function options() {
    try {
      const response = await network(url+'/settings',{ headers });
      if (!response.ok) throw new Error(unavailable);
      const settings = await response.json();
      return {
        configured:true,available:true,email:settings.external?.email === true,
        signup:settings.disable_signup !== true,google:config.google === true && settings.external?.google === true,
        apple:config.apple === true && settings.external?.apple === true,
      };
    } catch { return { ...inactive,configured:true }; }
  }
  async function identity(auth,result,fallback) {
    authError(result.error,fallback);
    const session = result.data.session;
    if (!session?.access_token || !Number.isFinite(session.expires_at)) throw new HttpError(401,'Verify your email before signing in.');
    const verified = await auth.getUser(session.access_token);
    authError(verified.error,fallback);
    const parsed = verifiedUser.safeParse(verified.data.user);
    if (!parsed.success) throw new HttpError(401,'Verify your email before signing in.');
    const lifetime = Math.min(3600,Math.floor(session.expires_at-Date.now()/1000));
    if (lifetime < 1) throw new HttpError(401,'Your sign-in expired. Try again.');
    return { issuer:url,subject:parsed.data.id,email:parsed.data.email,lifetime };
  }
  return {
    options,
    async register({ email,password }) {
      const auth = client();
      const status = await options();
      if (!status.available || !status.email || !status.signup) throw new HttpError(503,unavailable);
      authError((await auth.signUp({ email,password })).error,'Account creation could not be completed.');
    },
    async password({ email,password }) {
      const auth = client();
      return identity(auth,await auth.signInWithPassword({ email,password }),'Check your email and password.');
    },
    async verify({ email,code }) {
      const auth = client();
      return identity(auth,await auth.verifyOtp({ email,token:code,type:'email' }),'Check your verification code or request a new one.');
    },
    async recover({ email }) {
      const result = await client().resetPasswordForEmail(email);
      if (result.error?.status === 429 || (result.error && (!result.error.status || result.error.status >= 500))) authError(result.error,unavailable);
    },
    async reset({ email,code,password },accountFor) {
      const auth = client();
      const user = await identity(auth,await auth.verifyOtp({ email,token:code,type:'recovery' }),'Check your recovery code or request a new one.');
      const account = accountFor(user);
      if (!account) throw new HttpError(403,'Use an invited requester account.');
      authError((await auth.updateUser({ password })).error,'The password could not be changed.');
      return account;
    },
    async startOAuth(provider,redirectTo) {
      const status = await options();
      if (!status[provider]) throw new HttpError(503,'This sign-in provider is unavailable.');
      const storage = new Map();
      const auth = client({
        getItem:key => storage.get(key) ?? null,
        setItem:(key,value) => storage.set(key,value),
        removeItem:key => storage.delete(key),
      },'pkce');
      const result = await auth.signInWithOAuth({ provider,options:{ redirectTo,skipBrowserRedirect:true } });
      authError(result.error,unavailable);
      const target = new URL(result.data.url);
      if (target.origin !== base.origin || target.pathname !== '/auth/v1/authorize') throw new HttpError(503,unavailable);
      return { url:target.href,auth,flowId:result.data.flowId };
    },
    async completeOAuth({ auth,flowId },code) {
      const result = await auth.exchangeCodeForSession(code,flowId ? { flowId } : undefined);
      return identity(auth,result,'The sign-in link was invalid or had expired.');
    },
  };
}

export function profile(db,actor,changes) {
  const account = db.prepare('SELECT email, display_name AS displayName FROM requester_identities WHERE account_id=?').get(actor.id);
  if (!account) throw new HttpError(403,'Requester account access is required.');
  if (!changes) return account;
  const { displayName } = validate(z.strictObject({ displayName:z.string().trim().max(120) }),changes);
  db.prepare('UPDATE requester_identities SET display_name=? WHERE account_id=?').run(displayName,actor.id);
  return { ...account,displayName };
}

function inviteScope(db,actor,id) {
  if (workshopAccess(db,actor,id).role !== 'owner') throw new HttpError(403,'Workspace owner access is required.');
}

export function inviteList(db,actor,id) {
  inviteScope(db,actor,id);
  return db.prepare(`SELECT id,email,expires,CASE WHEN used_by IS NOT NULL THEN 'used'
    WHEN revoked=1 THEN 'revoked' WHEN expires<=? THEN 'expired' ELSE 'pending' END AS status
    FROM requester_invites WHERE workshop_id=? ORDER BY expires DESC LIMIT 100`).all(Date.now(),id);
}

export function createInvite(db,actor,id,input,origin) {
  inviteScope(db,actor,id);
  const { email } = validate(recovery,input);
  const secret = randomBytes(32).toString('hex');
  const expires = Date.now()+3*86400_000;
  const inviteId = randomUUID();
  atomic(db,() => {
    db.prepare('DELETE FROM requester_invites WHERE expires<?').run(Date.now()-30*86400_000);
    db.prepare('UPDATE requester_invites SET revoked=1 WHERE workshop_id=? AND email=? AND used_by IS NULL').run(id,email);
    const count = db.prepare('SELECT count(*) AS total FROM requester_invites WHERE workshop_id=? AND used_by IS NULL AND revoked=0 AND expires>?').get(id,Date.now());
    if (count.total >= 50) throw new HttpError(409,'Revoke a pending invitation before creating another.');
    db.prepare('INSERT INTO requester_invites (id,digest,workshop_id,created_by,email,expires) VALUES (?,?,?,?,?,?)')
      .run(inviteId,digest(secret),id,actor.id,email,expires);
  });
  return { id:inviteId,link:new URL('/#requester?invite='+secret,origin).href,expires };
}

export function revokeInvite(db,actor,id,input) {
  inviteScope(db,actor,id);
  const inviteId = validate(z.strictObject({ id:uuid }),input).id;
  const result = db.prepare('UPDATE requester_invites SET revoked=1 WHERE id=? AND workshop_id=? AND used_by IS NULL').run(inviteId,id);
  if (!result.changes) throw new HttpError(404,'Pending invitation not found.');
}

function openInvite(db,hash,email) {
  const invite = db.prepare(`SELECT i.id,i.email,i.workshop_id FROM requester_invites i
    JOIN workshops w ON w.id=i.workshop_id AND w.archived_at IS NULL
    JOIN workshop_members m ON m.workshop_id=i.workshop_id AND m.account_id=i.created_by AND m.role='owner'
    WHERE i.digest=? AND i.expires>? AND i.used_by IS NULL AND i.revoked=0`).get(hash,Date.now());
  if (!invite || (email && invite.email !== email)) throw new HttpError(403,invalidInvite);
  return invite;
}

function requesterAccount(db,verified) {
  return db.prepare(`SELECT a.id,a.username,a.role,1 AS requester FROM accounts a
    JOIN requester_identities i ON i.account_id=a.id WHERE i.issuer=? AND i.subject=? AND a.role='friend'`).get(verified.issuer,verified.subject);
}

export function requestAccount(db,verified,inviteHash,canEnrol) {
  const invite = inviteHash ? openInvite(db,inviteHash,verified.email) : null;
  let account = requesterAccount(db,verified);
  if (!account) {
    if (!invite || !canEnrol) throw new HttpError(403,'Verify your email using a current workshop invitation.');
    const id = randomUUID();
    const username = 'requester-'+randomBytes(12).toString('hex');
    db.prepare("INSERT INTO accounts VALUES (?,?,'friend','!')").run(id,username);
    db.prepare('DELETE FROM workshop_members WHERE account_id=?').run(id);
    db.prepare('INSERT INTO requester_identities (issuer,subject,account_id,email) VALUES (?,?,?,?)').run(verified.issuer,verified.subject,id,verified.email);
    account = { id,username,role:'friend',requester:1 };
  }
  if (invite) {
    db.prepare("INSERT INTO workshop_members VALUES (?,?,'friend') ON CONFLICT(workshop_id,account_id) DO UPDATE SET role='friend'").run(invite.workshop_id,account.id);
    db.prepare('UPDATE requester_invites SET used_by=? WHERE id=?').run(account.id,invite.id);
  }
  return { account,workspace:invite?.workshop_id };
}

export function createRequesterFlow(provider,db) {
  const oauth = new Map();
  return {
    async submit(key,input,redirectTo) {
      if (!provider) throw new HttpError(404,'Requester sign-in is unavailable.');
      if (key === 'sign-up') {
        const data = validate(registration,input);
        openInvite(db,digest(data.invite),data.email);
        await provider.register(data);
        return { status:202,data:{ sent:true } };
      }
      if (key === 'recover') {
        await provider.recover(validate(recovery,input));
        return { status:202,data:{ sent:true } };
      }
      if (key === 'reset') {
        const account = await provider.reset(validate(reset,input),verified => requesterAccount(db,verified));
        db.prepare('DELETE FROM sessions WHERE account_id=?').run(account.id);
        return { status:200,data:{ updated:true } };
      }
      if (key === 'oauth') {
        const { provider:kind,invite } = validate(z.strictObject({ provider:external,invite:token.optional() }),input);
        const inviteHash = invite && digest(invite);
        if (inviteHash) openInvite(db,inviteHash);
        const current = Date.now();
        for (const [key,flow] of oauth) if (flow.expires <= current) oauth.delete(key);
        if (oauth.size >= 128) throw new HttpError(429,'Too many sign-ins are in progress. Try again shortly.');
        const started = await provider.startOAuth(kind,redirectTo);
        if (oauth.size >= 128) throw new HttpError(429,'Too many sign-ins are in progress. Try again shortly.');
        const secret = randomBytes(32).toString('hex');
        oauth.set(digest(secret),{ ...started,inviteHash,expires:current+10*60_000 });
        return { status:200,data:{ url:started.url },secret };
      }
      if (key !== 'sign-in' && key !== 'verify') throw new HttpError(404,'Requester action not found.');
      const data = validate(key === 'verify' ? verification : credentials,input);
      const inviteHash = data.invite && digest(data.invite);
      if (inviteHash) openInvite(db,inviteHash,data.email);
      const verified = await (key === 'verify' ? provider.verify(data) : provider.password(data));
      return { verified,inviteHash,canEnrol:key === 'verify' };
    },
    async complete(secret,params) {
      if (!provider || !token.safeParse(secret).success) throw new HttpError(401,'Sign-in expired.');
      const id = digest(secret);
      const transaction = oauth.get(id);
      oauth.delete(id);
      const codes = params.getAll('code');
      const valid = z.string().min(1).max(2048).safeParse(codes[0]);
      if (!transaction?.auth || transaction.expires <= Date.now() || codes.length !== 1 || !valid.success || params.has('error')) {
        throw new HttpError(401,'Sign-in expired.');
      }
      const verified = await provider.completeOAuth(transaction,valid.data);
      const next = randomBytes(32).toString('hex');
      oauth.set(digest(next),{ verified,inviteHash:transaction.inviteHash,canEnrol:true,expires:Date.now()+120_000 });
      return next;
    },
    finish(secret) {
      if (!token.safeParse(secret).success) throw new HttpError(401,'Sign-in expired.');
      const id = digest(secret);
      const transaction = oauth.get(id);
      if (!transaction?.verified || transaction.expires <= Date.now()) throw new HttpError(401,'Sign-in expired.');
      oauth.delete(id);
      return transaction;
    },
  };
}
