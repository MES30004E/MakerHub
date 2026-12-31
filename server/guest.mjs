import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { HttpError, uuid, validate } from './domain.mjs';
import { digest } from './files.mjs';
import { followRequest, followedRequest, guestAccount, guestKey as secret, lostLink } from './guest-people.mjs';
import { personal, workshopAccess } from './workshops.mjs';
import { addRequest, requestDetail } from './workspace.mjs';

const dailyRequests = 30;
const submission = z.object({
  guestName:z.string().trim().min(1,'Enter your name.').max(80),
  contact:z.string().trim().max(240).default(''),
  clientRequestId:uuid,trackingKey:secret,deviceKey:secret.optional(),
});
const newSecret = () => randomBytes(32).toString('hex');
const guestActor = requestId => ({ id:guestAccount,role:'friend',requestId });

function ownerScope(registry,actor,id) {
  if (workshopAccess(registry,actor,id).role !== 'owner') throw new HttpError(403,'Workspace owner access is required.');
}

// The token only permits a submission, so it is stored in full and the owner can copy the link again.
export function requestLink(registry,actor,id,origin) {
  ownerScope(registry,actor,id);
  const row = registry.prepare('SELECT token FROM guest_links WHERE workshop_id=?').get(id);
  return { link:row ? new URL('/#request?key=' + row.token,origin).href : null };
}

export function setRequestLink(registry,actor,id,input,origin) {
  ownerScope(registry,actor,id);
  const { enabled } = validate(z.strictObject({ enabled:z.boolean() }),input);
  if (enabled) {
    registry.prepare('INSERT INTO guest_links VALUES (?,?) ON CONFLICT(workshop_id) DO UPDATE SET token=excluded.token').run(id,newSecret());
  } else registry.prepare('DELETE FROM guest_links WHERE workshop_id=?').run(id);
  return requestLink(registry,actor,id,origin);
}

export function linkedWorkshop(registry,key) {
  const row = secret.safeParse(key).success && registry.prepare(`SELECT w.id,w.name FROM guest_links g
    JOIN workshops w ON w.id=g.workshop_id AND w.archived_at IS NULL WHERE g.token=?`).get(key);
  if (!row) throw new HttpError(404,'This request link is no longer active. Ask the workshop for a new one.');
  return row;
}

export function trackedWorkshop(registry,id) {
  const row = registry.prepare('SELECT id,name FROM workshops WHERE id=? AND archived_at IS NULL').get(id);
  if (!row) throw new HttpError(404,lostLink);
  return row;
}

export function trackedGuest(db,key) {
  const row = secret.safeParse(key).success && db.prepare('SELECT request_id FROM guest_requests WHERE digest=?').get(digest(key));
  if (!row) throw new HttpError(404,lostLink);
  return guestActor(row.request_id);
}

/** Opens a request from the list on a device, which holds its own key instead of the tracking link. */
export const listedGuest = (db,key,requestId) => guestActor(followedRequest(db,key,requestId));

export function guestDetail(db,actor) {
  const active = db.prepare('SELECT id,name,size FROM files WHERE target=? AND target_id=? AND deleted_at IS NULL ORDER BY created_at,version');
  return { ...requestDetail(db,actor,actor.requestId),files:active.all('requests',actor.requestId),photos:active.all('photos',actor.requestId) };
}

export function submitGuest(db,input) {
  const { guestName,contact,clientRequestId:id,trackingKey,deviceKey } = validate(submission,input);
  const hash = digest(trackingKey);
  const actor = guestActor(id);
  const prior = db.prepare('SELECT digest,name,contact FROM guest_requests WHERE request_id=?').get(id);
  if (prior) {
    if (prior.digest !== hash || prior.name !== guestName || prior.contact !== contact) throw new HttpError(409,'This submission ID has already been used.');
  } else {
    if (db.prepare('SELECT 1 FROM requests WHERE id=?').get(id) || db.prepare('SELECT 1 FROM guest_requests WHERE digest=?').get(hash)) {
      throw new HttpError(409,'This submission ID has already been used.');
    }
    const since = new Date(Date.now() - 86400_000).toISOString();
    const { total } = db.prepare('SELECT count(*) AS total FROM guest_requests g JOIN requests r ON r.id=g.request_id WHERE r.created_at>?').get(since);
    if (total >= dailyRequests) throw new HttpError(429,'The workshop has reached its daily request limit. Try again tomorrow.');
  }
  addRequest(db,actor,input);
  if (!prior) db.prepare('INSERT INTO guest_requests VALUES (?,?,?,?)').run(id,hash,guestName,contact);
  if (deviceKey) followRequest(db,deviceKey,id);
  return guestDetail(db,actor);
}

export function renewTracking(db,id,workshopId,origin) {
  const key = newSecret();
  const result = db.prepare('UPDATE guest_requests SET digest=? WHERE request_id=?').run(digest(key),id);
  if (!result.changes) throw new HttpError(404,'Guest request not found.');
  const url = new URL('/#track?key=' + key,origin);
  if (workshopId !== personal) url.searchParams.set('workspace',workshopId);
  return { link:url.href };
}
