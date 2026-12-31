import { createHash, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { atomic } from './db.mjs';
import { HttpError, referenceId } from './domain.mjs';
import { rowFor, visibleRequest } from './workspace.mjs';
import { findSpec } from './components.mjs';
import { modelById } from './models.mjs';
import { cleanJpeg } from './photos.mjs';

export const maxFile = 20 * 1024 * 1024;
const maxStorage = 512 * 1024 * 1024;
const maxGuestStorage = 256 * 1024 * 1024;
const maxGuestFiles = 3;
const maxPhotos = 10;
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const allowed = new Set(['.stl','.3mf','.obj','.step','.stp','.blend','.pdf','.jpg','.jpeg','.png','.webp','.txt','.csv','.zip','.kicad_pcb','.kicad_sch','.ino','.scad','.fcstd']);
const model = new Set(['.stl','.3mf','.obj','.step','.stp']);
const photo = new Set(['.jpg','.jpeg']);
const picture = new Set(['.png','.jpg','.jpeg','.webp']);
const modelAttachments = new Set([...model,'.blend','.scad','.fcstd','.png','.jpg','.jpeg','.webp']);

function checkTarget(db, actor, target, id) {
  referenceId(id);
  // A shared photo belongs to a request, so the same people can see it.
  if (target === 'requests' || target === 'photos') return visibleRequest(db, actor, id);
  if (target === 'models' && actor.role === 'owner') return modelById(db,id);
  if (target === 'component_specs' && actor.role === 'owner') return findSpec(db,id);
  if (actor.role !== 'owner' || !['projects','inventory','prints','bom'].includes(target)) throw new HttpError(404, 'Attachment target not found.');
  return rowFor(db, target, id);
}

const fieldList = 'id,target,target_id AS targetId,name,hash,size,version,deleted_at AS deletedAt,created_at AS createdAt';

function modelDuplicates(db,file) {
  if (file.target !== 'models' || !model.has(extname(file.name).toLowerCase()) || file.deletedAt) return file;
  const identicalModels = db.prepare(`SELECT DISTINCT models.id,json_extract(models.data,'$.name') AS name
    FROM files JOIN models ON models.id=files.target_id
    WHERE files.target='models' AND files.hash=? AND files.target_id<>? AND files.deleted_at IS NULL
      AND (lower(files.name) LIKE '%.stl' OR lower(files.name) LIKE '%.3mf' OR lower(files.name) LIKE '%.obj'
        OR lower(files.name) LIKE '%.step' OR lower(files.name) LIKE '%.stp')
    ORDER BY name,models.id LIMIT 12`).all(file.hash,file.targetId);
  return { ...file,identicalModels };
}

export function listFiles(db, actor, target, id) {
  if (target || id) {
    checkTarget(db, actor, target, id);
    const query = actor.role === 'owner' ? '' : ' AND deleted_at IS NULL';
    return db.prepare('SELECT ' + fieldList + ' FROM files WHERE target=? AND target_id=?' + query + ' ORDER BY created_at DESC,version DESC').all(target, id).map(file => modelDuplicates(db,file));
  }
  if (actor.role !== 'owner') throw new HttpError(403, 'Select one of your requests.');
  return db.prepare('SELECT ' + fieldList + " FROM files WHERE target<>'requests' OR EXISTS (SELECT 1 FROM requests WHERE id=files.target_id AND submitted_at IS NOT NULL) ORDER BY created_at DESC,version DESC").all();
}

function checkGuestSpace(db,requestId,size) {
  const { total } = db.prepare("SELECT count(*) AS total FROM files WHERE target='requests' AND target_id=? AND deleted_at IS NULL").get(requestId);
  if (total >= maxGuestFiles) throw new HttpError(409,'A request can have up to three files.');
  const { used } = db.prepare("SELECT coalesce(sum(f.size),0) AS used FROM files f JOIN guest_requests g ON g.request_id=f.target_id WHERE f.target='requests' AND f.deleted_at IS NULL").get();
  if (used + size > maxGuestStorage) throw new HttpError(409,'The workshop cannot accept more files right now. Send a model link instead.');
}

function checkPhotoSpace(db,requestId) {
  const { total } = db.prepare("SELECT count(*) AS total FROM files WHERE target='photos' AND target_id=? AND deleted_at IS NULL").get(requestId);
  if (total >= maxPhotos) throw new HttpError(409,'You can share up to ten photos. Stop sharing one first.');
}

function fileRecord(db, actor, id) {
  const file = db.prepare('SELECT ' + fieldList + ' FROM files WHERE id=?').get(id);
  if (!file) throw new HttpError(404, 'Attachment not found.');
  checkTarget(db, actor, file.target, file.targetId);
  return file;
}

function validateContent(name, bytes, target) {
  const ext = extname(name).toLowerCase();
  if (!allowed.has(ext) || (target === 'requests' && !model.has(ext)) || (target === 'models' && !modelAttachments.has(ext)) || (target === 'photos' && !photo.has(ext)) || (['bom','component_specs'].includes(target) && !picture.has(ext))) throw new HttpError(400, 'This file extension is unsupported.');
  if (!bytes.length) throw new HttpError(400, 'Choose a non-empty file.');
  const head = bytes.subarray(0, 24);
  const text = head.toString('utf8');
  const matches = {
    '.png': () => head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    '.jpg': () => head.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    '.jpeg': () => head.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    '.webp': () => text.startsWith('RIFF') && head.subarray(8, 12).toString() === 'WEBP',
    '.pdf': () => text.startsWith('%PDF-'),
    '.zip': () => head.subarray(0, 4).equals(Buffer.from('504b0304', 'hex')),
    '.fcstd': () => head.subarray(0, 4).equals(Buffer.from('504b0304', 'hex')),
    '.3mf': () => head.subarray(0, 4).equals(Buffer.from('504b0304', 'hex')),
    '.stl': () => /^solid\s/i.test(text) || (bytes.length >= 84 && bytes.readUInt32LE(80) * 50 + 84 === bytes.length),
    '.step': () => text.startsWith('ISO-10303-21'),
    '.stp': () => text.startsWith('ISO-10303-21'),
  };
  if ((matches[ext] && !matches[ext]()) || (!matches[ext] && ['.obj','.txt','.csv','.ino','.scad'].includes(ext) && bytes.includes(0))) {
    throw new HttpError(400, 'The file content does not match its expected format.');
  }
}

export function addFile(db, root, actor, target, targetId, inputName, bytes) {
  const record = checkTarget(db, actor, target, targetId);
  if (target === 'photos') {
    if (actor.role !== 'owner') throw new HttpError(403,'Owner access is required.');
    if (!['Completed','Collected'].includes(record.status)) throw new HttpError(409,'Share photos once the print is finished.');
  }
  if (actor.role === 'friend' && !['Draft','Submitted','Awaiting clarification'].includes(record.status)) {
    throw new HttpError(409, 'Files cannot be added in this request status.');
  }
  const name = inputName?.normalize('NFC').trim();
  if (!name || name.length > 160 || name.startsWith('.') || /[/\\\p{C}]/u.test(name)) {
    throw new HttpError(400, 'Use a file name without path separators or control characters.');
  }
  validateContent(name, bytes, target);
  if (target === 'photos') bytes = cleanJpeg(bytes);
  const hash = digest(bytes);
  return atomic(db, () => {
    const existing = db.prepare('SELECT ' + fieldList + ' FROM files WHERE target=? AND target_id=? AND name=? AND hash=? AND deleted_at IS NULL ORDER BY version DESC LIMIT 1')
      .get(target, targetId, name, hash);
    if (existing) return { value: modelDuplicates(db,existing), status: 200 };
    if (target === 'photos') checkPhotoSpace(db,targetId);
    if (actor.requestId) checkGuestSpace(db,targetId,bytes.length);
    const size = db.prepare('SELECT coalesce(sum(size),0) AS total FROM (SELECT size FROM files GROUP BY hash)').get().total;
    const destination = join(root, 'blobs', hash);
    const knownBlob = db.prepare('SELECT 1 FROM files WHERE hash=?').get(hash);
    if (!knownBlob && size + bytes.length > maxStorage) throw new HttpError(409, 'Local attachment storage is full.');
    if (!existsSync(destination)) {
      const stage = join(root, 'blobs', '.incoming-' + randomUUID());
      try {
        writeFileSync(stage, bytes, { mode: 0o600, flag: 'wx', flush: true });
        renameSync(stage, destination);
      } finally {
        rmSync(stage, { force: true });
      }
    } else if (digest(readFileSync(destination)) !== hash) {
      throw new HttpError(503, 'The existing attachment failed integrity verification.');
    }
    const { version } = db.prepare('SELECT coalesce(max(version),0)+1 AS version FROM files WHERE target=? AND target_id=? AND name=?').get(target, targetId, name);
    const value = { id: randomUUID(), target, targetId, name, hash, size: bytes.length, version, deletedAt: null, createdAt: new Date().toISOString() };
    db.prepare('INSERT INTO files VALUES (?,?,?,?,?,?,?,?,?)').run(value.id, target, targetId, name, hash, bytes.length, version, null, value.createdAt);
    return { value:modelDuplicates(db,value), status: 201 };
  });
}

/** Removes the contents of deleted files, unless another file has the same contents. */
export function dropBlobs(db,root,hashes) {
  for (const hash of hashes) {
    if (validHash(hash) && !db.prepare('SELECT 1 FROM files WHERE hash=?').get(hash)) rmSync(join(root,'blobs',hash),{ force:true });
  }
}

export function download(db, root, actor, id, preview) {
  const file = fileRecord(db, actor, id);
  if (file.deletedAt || !validHash(file.hash)) throw new HttpError(404, 'Attachment not found.');
  const contentTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  const type = preview ? contentTypes[extname(file.name).toLowerCase()] : 'application/octet-stream';
  if (!type) throw new HttpError(400, 'Inline preview is available for images only.');
  let bytes;
  try { bytes = readFileSync(join(root, 'blobs', file.hash)); }
  catch { throw new HttpError(503, 'The attachment could not be read. Check the workspace storage.'); }
  if (bytes.length !== file.size || digest(bytes) !== file.hash) throw new HttpError(503, 'The attachment failed integrity verification.');
  return { file, bytes, type };
}

/** A guest can open the photos shared on their own request, and no other file. */
export function guestPhoto(db,root,actor,id) {
  if (fileRecord(db,actor,id).target !== 'photos') throw new HttpError(404,'Attachment not found.');
  return download(db,root,actor,id,true);
}

export function fileState(db, actor, id, restore) {
  if (actor.role !== 'owner') throw new HttpError(403, 'Owner access is required.');
  const file = fileRecord(db, actor, id);
  const deletedAt = restore ? null : (file.deletedAt ?? new Date().toISOString());
  atomic(db, () => {
    if (restore && file.deletedAt && file.target === 'photos') checkPhotoSpace(db,file.targetId);
    db.prepare('UPDATE files SET deleted_at=? WHERE id=?').run(deletedAt, id);
  });
  return { ...file, deletedAt };
}
