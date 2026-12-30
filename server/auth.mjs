import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { HttpError, validate } from './domain.mjs';
import { digest } from './files.mjs';

const name = z.string().trim().min(3).max(48).regex(/^[a-zA-Z0-9._-]+$/);
const loginSchema = z.object({ username: name, password: z.string().min(1).max(256) });
const passwordSchema = z.string().min(14, 'Use at least 14 characters.').max(256);
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 48 * 1024 * 1024 };
const ttl = 12 * 60 * 60;
const hashPassword = (password, salt) => scryptSync(password, salt, 32, scryptOptions);

export function createAccount(db, username, role, password) {
  validate(z.enum(['owner','friend']), role);
  validate(name, username);
  validate(passwordSchema, password);
  const salt = randomBytes(16).toString('hex');
  const encoded = salt + ':' + hashPassword(password, salt).toString('hex');
  db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(randomUUID(), username.trim(), role, encoded);
}

export function cookieSettings(origin, secure) {
  const prefix = secure ? '__Host-' : '';
  return { secure, name: prefix + 'makerhub_session_' + digest(origin).slice(0,16) };
}

function cookieHeader(token, maxAge, cookie) {
  return cookie.name + '=' + token + '; Path=/; Max-Age=' + maxAge + '; HttpOnly; SameSite=Strict' + (cookie.secure ? '; Secure' : '');
}

function tokenHash(req, cookie) {
  const prefix = cookie.name + '=';
  const cookies = (req.headers.cookie ?? '').split(';').map(item => item.trim()).filter(item => item.startsWith(prefix));
  if (cookies.length !== 1) return null;
  const token = cookies[0].slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export function currentActor(db, req, cookie) {
  const token = tokenHash(req, cookie);
  if (!token) return null;
  return db.prepare('SELECT a.id,a.role,a.username,EXISTS(SELECT 1 FROM requester_identities WHERE account_id=a.id) AS requester FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.digest=? AND s.expires>?')
    .get(token, Date.now()) ?? null;
}

export function signIn(db, req, res, cookie, input) {
  const { username, password } = validate(loginSchema, input);
  const account = db.prepare('SELECT id,role,username,password FROM accounts WHERE username=?').get(username);
  const [salt, stored] = /^[a-f0-9]{32}:[a-f0-9]{64}$/.test(account?.password ?? '')
    ? account.password.split(':') : ['00000000000000000000000000000000','0'.repeat(64)];
  const matches = timingSafeEqual(hashPassword(password, salt), Buffer.from(stored, 'hex'));
  if (!matches || !account || account.password === '!') throw new HttpError(401, 'Check your username and password.');
  res.setHeader('Set-Cookie',createSession(db,req,cookie,account.id,ttl));
  return { role:account.role,username:account.username };
}

export function createSession(db,req,cookie,accountId,lifetime) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').run(Date.now(),tokenHash(req,cookie));
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token),accountId,Date.now()+lifetime*1000);
  return cookieHeader(token,lifetime,cookie);
}

export function signOut(db, req, res, cookie) {
  db.prepare('DELETE FROM sessions WHERE digest=?').run(tokenHash(req, cookie));
  res.setHeader('Set-Cookie', cookieHeader('', 0, cookie));
}
