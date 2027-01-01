import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { hashPin, passwordMatches } from './auth.mjs';
import { HttpError, validate } from './domain.mjs';
import { digest } from './files.mjs';
import { paymentView } from './payments.mjs';

export const guestAccount = '00000000-0000-4000-8000-000000000001';
export const guestKey = z.string().regex(/^[a-f0-9]{64}$/);
export const pinLinkKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const lostLink = 'This tracking link is not valid. Ask the workshop for a new one.';
const maxDevices = 20;
const maxFollows = 200;

const plain = value => value.normalize('NFKC').trim().replace(/\s+/g,' ');
const nameKey = value => plain(value).toLowerCase();
const steps = pin => [...pin].slice(1).map((digit,index) => Number(digit) - Number(pin[index]));
// Six digits, but not a pattern someone would try first.
const pinCode = z.string().regex(/^\d{6}$/,'Use six digits.').refine(pin => new Set(pin).size > 2 && new Set(steps(pin)).size > 1,'Choose a PIN that is harder to guess.');
const pinInput = z.strictObject({ name:z.string().min(1,'Enter your name.').max(80).refine(value => plain(value),'Enter your name.'),pin:pinCode });
const signInInput = z.strictObject({ name:z.string().min(1,'Enter your name.').max(80),pin:z.string().regex(/^\d{6}$/,'Use six digits.'),deviceKey:guestKey });
const now = () => new Date().toISOString();
const pinLink = (token,id) => createHmac('sha256',Buffer.from(token,'hex'))
  .update('makerhub:my-requests:pin:' + id).digest('base64url');

const personFor = (db,key) => guestKey.safeParse(key).success
  ? db.prepare('SELECT p.* FROM guest_devices d JOIN guest_people p ON p.id=d.person_id WHERE d.digest=?').get(digest(key)) : undefined;
function knownPerson(db,key) {
  const person = personFor(db,key);
  if (!person) throw new HttpError(404,'This device has no saved requests.');
  return person;
}
function addDevice(db,key,personId) {
  db.prepare('INSERT INTO guest_devices VALUES (?,?,?) ON CONFLICT(digest) DO UPDATE SET person_id=excluded.person_id,created_at=excluded.created_at').run(digest(key),personId,now());
  db.prepare('DELETE FROM guest_devices WHERE digest IN (SELECT digest FROM guest_devices WHERE person_id=? ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET ?)').run(personId,maxDevices);
}
/** Nobody can reach a person without a PIN or a device, so they are removed. Their requests stay. */
const tidy = (db,personId) => db.prepare('DELETE FROM guest_people WHERE id=? AND pin IS NULL AND NOT EXISTS (SELECT 1 FROM guest_devices WHERE person_id=guest_people.id)').run(personId);

/** Adds a request to the list on this device. The caller has already checked that the device may see it. */
export function followRequest(db,key,requestId) {
  let id = personFor(db,key)?.id;
  if (!id) {
    id = randomUUID();
    db.prepare('INSERT INTO guest_people (id,created_at) VALUES (?,?)').run(id,now());
    addDevice(db,key,id);
  }
  if (db.prepare('SELECT count(*) AS total FROM guest_follows WHERE person_id=?').get(id).total >= maxFollows) {
    return Boolean(db.prepare('SELECT 1 FROM guest_follows WHERE person_id=? AND request_id=?').get(id,requestId));
  }
  db.prepare('INSERT OR IGNORE INTO guest_follows VALUES (?,?)').run(id,requestId);
  return true;
}

export function followedRequest(db,key,requestId) {
  const person = personFor(db,key);
  if (!person || !db.prepare('SELECT 1 FROM guest_follows WHERE person_id=? AND request_id=?').get(person.id,requestId)) throw new HttpError(404,lostLink);
  return requestId;
}

export function myRequests(db,key,token) {
  const person = knownPerson(db,key);
  const rows = db.prepare('SELECT r.* FROM guest_follows f JOIN requests r ON r.id=f.request_id WHERE f.person_id=? ORDER BY r.updated_at DESC,r.id').all(person.id);
  return { name:person.name,pin:Boolean(person.pin),...(person.pin && token && { signInKey:pinLink(token,person.id) }),requests:rows.map(row => {
    const { name,copies,material,colour,filaments } = JSON.parse(row.data);
    return { id:row.id,name,copies,material,colour,filaments,status:row.status,quote:row.quote,due:paymentView(db,row,'friend').due,createdAt:row.created_at,updatedAt:row.updated_at };
  }) };
}

export function setPin(db,key,input,token) {
  const person = knownPerson(db,key);
  const { name,pin } = validate(pinInput,input);
  if (db.prepare('SELECT 1 FROM guest_people WHERE name_key=? AND id<>?').get(nameKey(name),person.id)) {
    throw new HttpError(409,'Someone already uses that name with a PIN. Add an initial or a surname.');
  }
  db.prepare('UPDATE guest_people SET name=?,name_key=?,pin=? WHERE id=?').run(plain(name),nameKey(name),hashPin(pin),person.id);
  return myRequests(db,key,token);
}

/** The name is locked as well as the visitor, so trying from many addresses does not give more guesses. */
export function checkPin(db,input,lock,visitor,scope,link) {
  const { name,pin,deviceKey } = validate(signInInput,input);
  const names = 'name:' + scope + ':' + nameKey(name);
  lock.check(visitor);
  const person = db.prepare('SELECT * FROM guest_people WHERE name_key=?').get(nameKey(name));
  const matchesLink = !link || timingSafeEqual(Buffer.from(link.key),Buffer.from(pinLink(link.token,person?.id ?? '')));
  // Reject mismatched legacy list links without counting them against the name.
  if (matchesLink) lock.check(names);
  const matchesPin = passwordMatches(person && { password:person.pin },pin);
  if (!matchesPin || !matchesLink) {
    lock.failed(visitor);
    if (matchesLink) lock.failed(names);
    throw new HttpError(403,'That username and PIN do not match.');
  }
  lock.passed(names);
  return { personId:person.id,deviceKey };
}

export function addToPerson(db,{ personId,deviceKey },token) {
  const before = personFor(db,deviceKey);
  // Requests sent from a new phone before signing in join the list. Someone else's list on a shared device does not.
  if (before && before.id !== personId && !before.pin) db.prepare('INSERT OR IGNORE INTO guest_follows SELECT ?,request_id FROM guest_follows WHERE person_id=?').run(personId,before.id);
  addDevice(db,deviceKey,personId);
  if (before) tidy(db,before.id);
  return myRequests(db,deviceKey,token);
}

export function forgetDevice(db,key) {
  const person = knownPerson(db,key);
  db.prepare('DELETE FROM guest_devices WHERE digest=?').run(digest(key));
  tidy(db,person.id);
  return { forgotten:true };
}
