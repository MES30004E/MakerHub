import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { setPassword } from './auth.mjs';
import { atomic } from './db.mjs';
import { HttpError, validate } from './domain.mjs';
import { digest } from './files.mjs';
import { remember, requestLimit } from './limits.mjs';

const lifetime = 20 * 60_000;
const emailAddress = z.string().trim().toLowerCase().pipe(z.email().max(254));
const destination = z.strictObject({ email:emailAddress });
const confirmation = z.strictObject({ code:z.string().regex(/^\d{8}$/,'Enter the eight-digit code from your email.') });
const reset = z.strictObject({ token:z.string().regex(/^[a-f0-9]{64}$/),password:z.string() });
const config = z.strictObject({
  host:z.string().regex(/^[a-z0-9.-]{1,253}$/i),port:z.enum(['465','587']),
  user:z.string().min(1).max(254),password:z.string().min(1).max(512),from:emailAddress,
});

export function recoveryMailer() {
  const path = process.env.MAKERHUB_SMTP_CONFIG;
  if (!path) return null;
  try {
    const [host,port,user,password,from,...extra] = readFileSync(path,'utf8').replace(/\r?\n$/,'').split(/\r?\n/);
    if (extra.length) throw new Error();
    const mail = config.parse({ host,port,user,password,from });
    const transport = nodemailer.createTransport({ host:mail.host,port:Number(mail.port),secure:mail.port === '465',
      requireTLS:mail.port === '587',auth:{ user:mail.user,pass:mail.password },
      connectionTimeout:8_000,greetingTimeout:8_000,socketTimeout:15_000,disableFileAccess:true,disableUrlAccess:true });
    return message => transport.sendMail({ from:{ name:'MakerHub',address:mail.from },...message });
  } catch {
    throw new Error('MakerHub could not read a valid SMTP configuration.');
  }
}

export function recoveryEmail(db,address,send) {
  const pending = new Map();
  const resets = new Map();
  const limit = requestLimit();
  let sending = 0;
  const saved = id => db.prepare('SELECT email FROM recovery_emails WHERE account_id=?').get(id)?.email;
  const accountFor = email => db.prepare(`SELECT a.id,a.username,a.password,e.binding FROM recovery_emails e JOIN accounts a ON a.id=e.account_id
    WHERE e.email=? AND a.password<>'!'`).get(email);
  const available = () => Boolean(send);
  function requireMail() {
    if (!available()) throw new HttpError(404,'Email recovery is unavailable.');
  }
  function deliver(purpose,{ to,subject,text }) {
    if (sending >= 4) throw new HttpError(429,'Email delivery is busy. Try again in a minute.');
    limit('mail',20);
    limit(purpose + ':' + to,1);
    sending += 1;
    return Promise.resolve().then(() => send({ to,subject,text }))
      .catch(() => { throw new HttpError(503,'MakerHub could not send email. Try again later.'); })
      .finally(() => { sending -= 1; });
  }

  return {
    available,
    overview(account) {
      const email = saved(account.id);
      if (email || available()) return { available:available(),email:email ?? null };
    },
    async startVerification(account,input) {
      requireMail();
      const { email } = validate(destination,input);
      limit('verify:' + account.id,3);
      const code = String(randomInt(100_000_000)).padStart(8,'0');
      const delivery = deliver('verify',{ to:email,subject:'Verify your MakerHub recovery email',
        text:`Enter this code in MakerHub Settings to verify your recovery email.\n\n${code}\n\nThis code expires in 20 minutes. If you did not request it, you can ignore this email.` });
      const entry = { email,hash:digest(code),expires:Date.now()+lifetime,attempts:0 };
      remember(pending,account.id,entry);
      try { await delivery; }
      catch (error) {
        if (pending.get(account.id) === entry) pending.delete(account.id);
        throw error;
      }
    },
    verify(account,input) {
      requireMail();
      const { code } = validate(confirmation,input);
      const entry = pending.get(account.id);
      if (!entry || entry.expires <= Date.now() || entry.attempts >= 5) throw new HttpError(400,'That code has expired. Request a new one.');
      entry.attempts += 1;
      if (!timingSafeEqual(Buffer.from(digest(code),'hex'),Buffer.from(entry.hash,'hex'))) throw new HttpError(400,'Check the code in your email.');
      atomic(db,() => {
        const existing = accountFor(entry.email);
        if (existing && existing.id !== account.id) throw new HttpError(409,'That address is already in use. Choose a different recovery email.');
        db.prepare(`INSERT INTO recovery_emails VALUES (?,?,?) ON CONFLICT(account_id)
          DO UPDATE SET email=excluded.email,binding=excluded.binding`).run(account.id,entry.email,randomBytes(16).toString('hex'));
      });
      pending.delete(account.id);
    },
    remove(account) {
      pending.delete(account.id);
      db.prepare('DELETE FROM recovery_emails WHERE account_id=?').run(account.id);
    },
    request(visitor,input) {
      requireMail();
      limit('request:' + visitor,5);
      const { email } = validate(destination,input);
      // Mail delivery runs after the response so the form gives the same result for every address.
      setImmediate(async () => {
        try {
          const account = accountFor(email);
          if (!account) return;
          // Anyone can type this address in, so an unused link is not replaced until half its time has gone.
          const fresh = [...resets.values()].some(entry => entry.email === email && entry.binding === account.binding
            && entry.password === account.password && entry.expires > Date.now()+lifetime/2);
          if (fresh) return;
          const token = randomBytes(32).toString('hex');
          const link = new URL('/#reset-email?token='+token,address()).href;
          const delivery = deliver('recovery',{ to:email,subject:'Recover your MakerHub account',
            text:`Your MakerHub username is ${account.username}. If you forgot your password, open this link to set a new one:\n\n${link}\n\nThe link works once and expires in 20 minutes. If you did not request it, you can ignore this email.` });
          const hash = digest(token);
          remember(resets,hash,{ email,password:account.password,binding:account.binding,expires:Date.now()+lifetime });
          try { await delivery; }
          catch (error) { resets.delete(hash);throw error; }
        } catch (error) {
          if (error.status !== 429) console.warn('MakerHub recovery email could not be sent.');
        }
      });
    },
    reset(input) {
      requireMail();
      const { token,password } = validate(reset,input);
      const hash = digest(token);
      const entry = resets.get(hash);
      if (!entry || entry.expires <= Date.now()) throw new HttpError(400,'This reset link has expired. Request a new email.');
      const account = atomic(db,() => {
        const account = accountFor(entry.email);
        if (account?.binding !== entry.binding || account.password !== entry.password) throw new HttpError(400,'This reset link is no longer valid. Request a new email.');
        setPassword(db,account.id,password);
        db.prepare('DELETE FROM sessions WHERE account_id=?').run(account.id);
        return account;
      });
      resets.delete(hash);
      pending.delete(account.id);
      return { username:account.username };
    },
  };
}
