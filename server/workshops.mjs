import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { atomic, openWorkspace } from './db.mjs';
import { HttpError, uuid, validate } from './domain.mjs';

export const personal = 'personal';
const name = z.string().trim().min(1).max(72);
const createInput = z.strictObject({ name });
const editInput = z.strictObject({ name: name.optional(), archived: z.boolean().optional() });
const memberInput = z.strictObject({
  username: z.string().trim().min(3).max(48).regex(/^[a-zA-Z0-9._-]+$/),
  role: z.enum(['owner','friend']).nullable(),
});
const validId = id => id === personal || uuid.safeParse(id).success;
const membership = `
  SELECT w.id,w.name,w.archived_at AS archivedAt,m.role
  FROM workshops w JOIN workshop_members m ON m.workshop_id=w.id
`;

export function childRoot(root,id) {
  if (!uuid.safeParse(id).success) throw new Error('Invalid workshop directory identifier.');
  return join(root,'workshops',id);
}

export function childIds(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workshops'").get()) return [];
  return db.prepare("SELECT id FROM workshops WHERE id <> ? ORDER BY id").all(personal)
    .map(({ id }) => {
      if (!uuid.safeParse(id).success) throw new Error('Invalid workshop in catalogue.');
      return id;
    });
}

export function listWorkshops(registry,actor) {
  return registry.prepare(membership + " WHERE m.account_id=? AND (w.archived_at IS NULL OR m.role='owner') ORDER BY w.id<>?,w.name COLLATE NOCASE,w.id")
    .all(actor.id,personal);
}

export function workshopAccess(registry,actor,id,{ archived = false } = {}) {
  if (!validId(id)) throw new HttpError(404,'Workspace unavailable.');
  const row = registry.prepare(membership + ' WHERE m.account_id=? AND w.id=?').get(actor.id,id);
  if (!row || (row.archivedAt && !(archived && row.role === 'owner'))) throw new HttpError(404,'Workspace unavailable.');
  return row;
}

function ownerAccess(registry,actor,id,archived = false) {
  const workshop = workshopAccess(registry,actor,id,{ archived });
  if (workshop.role !== 'owner') throw new HttpError(403,'Workspace owner access is required.');
  return workshop;
}

function mirrorAccount(db,account,role) {
  // Copies the stable requester attribution only. Authentication is always handled by the registry.
  db.prepare("INSERT INTO accounts VALUES (?,?,?,'!') ON CONFLICT(id) DO UPDATE SET role=excluded.role").run(account.id,account.username,role);
}

export function workshopStores(registry,root) {
  const stores = new Map();
  function get(id) {
    if (id === personal) return { db:registry,root };
    if (stores.has(id)) return stores.get(id);
    const directory = childRoot(root,id);
    if (!existsSync(join(directory,'makerhub.sqlite'))) throw new HttpError(503,'The workspace storage is unavailable.');
    const store = { db:openWorkspace(directory),root:directory };
    stores.set(id,store);
    return store;
  }

  function create(actor,input) {
    if (actor.role !== 'owner') throw new HttpError(403,'Only a local owner can create a workspace.');
    const { name: title } = validate(createInput,input);
    const id = randomUUID();
    const directory = childRoot(root,id);
    mkdirSync(join(root,'workshops'),{ recursive:true,mode:0o700 });
    mkdirSync(directory,{ mode:0o700 });
    let db;
    try {
      db = openWorkspace(directory);
      mirrorAccount(db,actor,'owner');
      atomic(registry, () => {
        if (registry.prepare('SELECT count(*) AS total FROM workshops').get().total >= 32) throw new HttpError(409,'The workspace limit has been reached.');
        registry.prepare('INSERT INTO workshops (id,name) VALUES (?,?)').run(id,title);
        registry.prepare("INSERT INTO workshop_members VALUES (?,?,'owner')").run(id,actor.id);
      });
    } catch (error) {
      db?.close();
      rmSync(directory,{ recursive:true,force:true });
      throw error;
    }
    stores.set(id,{ db,root:directory });
    return workshopAccess(registry,actor,id);
  }

  function update(actor,id,input) {
    const current = ownerAccess(registry,actor,id,true);
    const changes = validate(editInput,input);
    if (id === personal && changes.archived) throw new HttpError(409,'The default workspace remains available for local access.');
    const archivedAt = changes.archived === undefined ? current.archivedAt : changes.archived ? current.archivedAt ?? new Date().toISOString() : null;
    registry.prepare('UPDATE workshops SET name=?,archived_at=? WHERE id=?').run(changes.name ?? current.name,archivedAt,id);
    return workshopAccess(registry,actor,id,{ archived:true });
  }

  function members(actor,id) {
    ownerAccess(registry,actor,id);
    return registry.prepare('SELECT a.username,m.role FROM workshop_members m JOIN accounts a ON a.id=m.account_id WHERE m.workshop_id=? ORDER BY a.username COLLATE NOCASE').all(id);
  }

  function setMember(actor,id,input) {
    ownerAccess(registry,actor,id);
    const { username,role } = validate(memberInput,input);
    const account = registry.prepare('SELECT id,username FROM accounts WHERE username=?').get(username);
    if (!account) throw new HttpError(404,'Create this local account before assigning workspace access.');
    if (role === 'owner' && registry.prepare('SELECT 1 FROM requester_identities WHERE account_id=?').get(account.id)) {
      throw new HttpError(403,'Invite-based accounts only have requester access.');
    }
    if (account.id === actor.id) throw new HttpError(409,'Another workspace owner can change your access.');
    if (role === null) {
      registry.prepare('DELETE FROM workshop_members WHERE workshop_id=? AND account_id=?').run(id,account.id);
    } else {
      if (id !== personal) mirrorAccount(get(id).db,account,role);
      registry.prepare(`
        INSERT INTO workshop_members VALUES (?,?,?)
        ON CONFLICT(workshop_id,account_id) DO UPDATE SET role=excluded.role
      `).run(id,account.id,role);
    }
    return members(actor,id);
  }

  return {
    get, create, update, members, setMember,
    ensureRequester(db,account) { if (db !== registry) mirrorAccount(db,account,'friend'); },
    close() { for (const { db } of stores.values()) db.close(); },
  };
}
