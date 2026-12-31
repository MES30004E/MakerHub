import { randomBytes, randomInt } from 'node:crypto';
import { isIP } from 'node:net';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { z } from 'zod';
import { cookieHeader, createSession, passwordMatches, sessionLifetime, setPassword, tokenHash } from './auth.mjs';
import { atomic } from './db.mjs';
import { HttpError, validate } from './domain.mjs';
import { digest } from './files.mjs';
import { remember as keep } from './limits.mjs';

const confirmTime = 10 * 60_000;
const flowSeconds = 5 * 60;
const maxPasskeys = 20;
// Ed25519, ES256 and RS256 cover Apple, Google, Windows and security keys.
const signatures = [-8,-7,-257];
const codeCount = 8;
// Leaves out I, L, O and U, which are easy to misread.
const letters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const encoded = z.string().min(1).max(12_000).regex(/^[A-Za-z0-9_-]+$/);
const credential = { id:encoded.max(1400),rawId:encoded.max(1400),type:z.literal('public-key'),
  authenticatorAttachment:z.string().max(40).nullish(),clientExtensionResults:z.record(z.string(),z.unknown()) };
const created = z.object({ ...credential,response:z.object({ clientDataJSON:encoded,attestationObject:encoded,transports:z.array(z.string().max(40)).max(10).optional() }) });
const used = z.object({ ...credential,response:z.object({ clientDataJSON:encoded,authenticatorData:encoded,signature:encoded,userHandle:encoded.nullish() }) });
const addSchema = z.strictObject({ response:created,name:z.string().trim().min(1).max(60) });
const signInSchema = z.strictObject({ response:used,remember:z.boolean().optional() });
const confirmSchema = z.union([z.strictObject({ password:z.string().min(1).max(256) }),z.strictObject({ response:used })]);
const passwordSchema = z.strictObject({ password:z.string() });
const recoverySchema = z.strictObject({ username:z.string().trim().min(1).max(48),code:z.string().min(1).max(80),password:z.string(),remember:z.boolean().optional() });

const plainCode = code => code.toUpperCase().replace(/[\s-]/g,'').replaceAll('O','0').replace(/[IL]/g,'1');
const newCode = () => Array.from({ length:4 },() => Array.from({ length:4 },() => letters[randomInt(letters.length)]).join('')).join('-');
const refused = () => new HttpError(401,'That passkey did not work. Try again or use your password.');

/** Passkeys, recovery codes and password changes for accounts that sign in to MakerHub itself. */
export function accountSecurity(db,address) {
  const flows = new Map();
  // Browsers tie a passkey to a site name, so a numeric address cannot have one.
  const siteName = () => {
    const { hostname } = address();
    return isIP(hostname.replace(/^\[|\]$/g,'')) ? null : hostname;
  };
  const requireSite = () => {
    const site = siteName();
    if (!site) throw new HttpError(409,'Passkeys need a named address. Open MakerHub at its web address, or at localhost on this computer.');
    return site;
  };
  const flowCookie = cookie => ({ ...cookie,name:cookie.name + '_passkey' });

  // Each challenge works once, for one purpose and account, in the browser that asked for it.
  function begin(res,cookie,challenge,purpose,accountId = null) {
    const token = randomBytes(32).toString('hex');
    keep(flows,digest(token),{ challenge,purpose,accountId,expires:Date.now() + flowSeconds * 1000 });
    res.setHeader('Set-Cookie',cookieHeader(token,flowSeconds,flowCookie(cookie)));
  }
  function finish(req,cookie,purpose,accountId = null) {
    const key = tokenHash(req,flowCookie(cookie));
    const flow = flows.get(key);
    flows.delete(key);
    if (!flow || flow.expires < Date.now() || flow.purpose !== purpose || flow.accountId !== accountId) {
      throw new HttpError(400,'That passkey request expired. Try again.');
    }
    return flow.challenge;
  }

  async function askFor(res,cookie,purpose,account) {
    const allowCredentials = account && passkeysOf(account.id).map(({ id,transports }) => ({ id,transports:JSON.parse(transports) }));
    const options = await generateAuthenticationOptions({ rpID:requireSite(),userVerification:'required',...(allowCredentials && { allowCredentials }) });
    begin(res,cookie,options.challenge,purpose,account?.id);
    return options;
  }
  async function check(response,challenge) {
    const saved = db.prepare('SELECT * FROM passkeys WHERE id=?').get(response.id);
    if (!saved) throw refused();
    const owner = response.response.userHandle;
    if (owner && Buffer.from(owner,'base64url').toString() !== saved.account_id) throw refused();
    let result;
    try {
      result = await verifyAuthenticationResponse({ response,expectedChallenge:challenge,expectedOrigin:address().origin,expectedRPID:requireSite(),
        credential:{ id:saved.id,publicKey:Buffer.from(saved.public_key,'base64url'),counter:saved.counter,transports:JSON.parse(saved.transports) } });
    } catch { throw refused(); }
    if (!result.verified) throw refused();
    return { id:saved.id,accountId:saved.account_id,before:saved.counter,after:result.authenticationInfo.newCounter };
  }
  // Checking takes a moment, so the passkey may have been removed or used again since.
  function recordUse(checked) {
    const result = db.prepare('UPDATE passkeys SET counter=?,last_used_at=? WHERE id=? AND counter=?')
      .run(checked.after,new Date().toISOString(),checked.id,checked.before);
    if (!result.changes) throw refused();
  }

  const passkeysOf = accountId => db.prepare('SELECT * FROM passkeys WHERE account_id=? ORDER BY created_at,id').all(accountId);
  const accountById = id => db.prepare('SELECT a.id,a.role,a.username,EXISTS(SELECT 1 FROM requester_identities WHERE account_id=a.id) AS requester FROM accounts a WHERE a.id=?').get(id);
  function requireConfirmed(req,cookie) {
    const session = db.prepare('SELECT confirmed FROM sessions WHERE digest=? AND expires>?').get(tokenHash(req,cookie),Date.now());
    if (session?.confirmed > Date.now() - confirmTime) return;
    const error = new HttpError(403,'Confirm it is you first.');
    error.confirm = true;
    throw error;
  }

  return {
    requireConfirmed,
    offered:() => Boolean(siteName() && db.prepare('SELECT 1 FROM passkeys LIMIT 1').get()),
    signInOptions:(res,cookie) => askFor(res,cookie,'sign-in'),
    async passkeySignIn(req,res,cookie,input) {
      const { response,remember } = validate(signInSchema,input);
      const checked = await check(response,finish(req,cookie,'sign-in'));
      const header = atomic(db,() => {
        recordUse(checked);
        return createSession(db,req,cookie,checked.accountId,sessionLifetime(remember));
      });
      res.setHeader('Set-Cookie',[header,cookieHeader('',0,flowCookie(cookie))]);
      return accountById(checked.accountId);
    },
    recover(req,res,cookie,input) {
      const { username,code,password,remember } = validate(recoverySchema,input);
      return atomic(db,() => {
        const account = db.prepare("SELECT id FROM accounts WHERE username=? AND password<>'!'").get(username);
        const spent = db.prepare('DELETE FROM recovery_codes WHERE digest=? AND account_id=?').run(digest(plainCode(code)),account?.id ?? '');
        if (!spent.changes) throw new HttpError(401,'Check your username and recovery code. Each code works once.');
        setPassword(db,account.id,password);
        db.prepare('DELETE FROM sessions WHERE account_id=?').run(account.id);
        res.setHeader('Set-Cookie',createSession(db,req,cookie,account.id,sessionLifetime(remember)));
        return accountById(account.id);
      });
    },

    overview:account => ({ passkeysAvailable:Boolean(siteName()),
      passkeys:passkeysOf(account.id).map(item => ({ id:item.id,name:item.name,createdAt:item.created_at,lastUsedAt:item.last_used_at })),
      recoveryCodes:db.prepare('SELECT count(*) AS total FROM recovery_codes WHERE account_id=?').get(account.id).total }),
    confirmOptions:(res,cookie,account) => askFor(res,cookie,'confirm',account),
    // Answers 403 rather than 401, because the device is still signed in.
    async confirm(req,cookie,account,input) {
      const { password,response } = validate(confirmSchema,input);
      if (response) {
        const checked = await check(response,finish(req,cookie,'confirm',account.id)).catch(error => {
          throw error.status === 401 ? new HttpError(403,error.message) : error;
        });
        if (checked.accountId !== account.id) throw new HttpError(403,'That passkey belongs to another account.');
        recordUse(checked);
      } else if (!passwordMatches(db.prepare('SELECT password FROM accounts WHERE id=?').get(account.id),password)) {
        const error = new HttpError(403,'That password is not right.');
        error.guess = true;
        throw error;
      }
      db.prepare('UPDATE sessions SET confirmed=? WHERE digest=?').run(Date.now(),tokenHash(req,cookie));
    },
    async addOptions(req,res,cookie,account) {
      const rpID = requireSite();
      requireConfirmed(req,cookie);
      const excludeCredentials = passkeysOf(account.id).map(({ id,transports }) => ({ id,transports:JSON.parse(transports) }));
      if (excludeCredentials.length >= maxPasskeys) throw new HttpError(409,'Remove a passkey before adding another.');
      const options = await generateRegistrationOptions({ rpName:'MakerHub',rpID,userName:account.username,userID:Buffer.from(account.id),
        attestationType:'none',supportedAlgorithmIDs:signatures,excludeCredentials,authenticatorSelection:{ residentKey:'required',userVerification:'required' } });
      begin(res,cookie,options.challenge,'add',account.id);
      return options;
    },
    async addPasskey(req,cookie,account,input) {
      const { response,name } = validate(addSchema,input);
      requireConfirmed(req,cookie);
      const expectedChallenge = finish(req,cookie,'add',account.id);
      let result;
      try { result = await verifyRegistrationResponse({ response,expectedChallenge,expectedOrigin:address().origin,expectedRPID:requireSite(),supportedAlgorithmIDs:signatures }); }
      catch { result = { verified:false }; }
      if (!result.verified) throw new HttpError(400,'That passkey could not be saved. Try again.');
      const { id,publicKey,counter } = result.registrationInfo.credential;
      atomic(db,() => {
        requireConfirmed(req,cookie);
        if (db.prepare('SELECT 1 FROM passkeys WHERE id=?').get(id)) throw new HttpError(409,'That passkey is already saved.');
        db.prepare('INSERT INTO passkeys VALUES (?,?,?,?,?,?,?,NULL)').run(id,account.id,Buffer.from(publicKey).toString('base64url'),counter,
          JSON.stringify(response.response.transports ?? []),name,new Date().toISOString());
      });
    },
    removePasskey(req,cookie,account,id) {
      requireConfirmed(req,cookie);
      if (!db.prepare('DELETE FROM passkeys WHERE id=? AND account_id=?').run(id,account.id).changes) throw new HttpError(404,'Passkey not found.');
    },
    changePassword(req,cookie,account,input) {
      const { password } = validate(passwordSchema,input);
      requireConfirmed(req,cookie);
      atomic(db,() => {
        setPassword(db,account.id,password);
        db.prepare('DELETE FROM sessions WHERE account_id=? AND digest<>?').run(account.id,tokenHash(req,cookie));
      });
    },
    makeCodes(req,cookie,account) {
      requireConfirmed(req,cookie);
      const codes = Array.from({ length:codeCount },newCode);
      atomic(db,() => {
        db.prepare('DELETE FROM recovery_codes WHERE account_id=?').run(account.id);
        for (const code of codes) db.prepare('INSERT INTO recovery_codes VALUES (?,?)').run(digest(plainCode(code)),account.id);
      });
      return codes;
    },
  };
}
