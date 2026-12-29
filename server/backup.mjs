import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { digest, maxFile, validHash } from './files.mjs';

const database = 'makerhub.sqlite';
const manifestName = 'manifest.json';

function checkFile(path, maxBytes, hash) {
  const info = lstatSync(path);
  if (!info.isFile() || info.size > maxBytes) throw new Error('Backup file has an invalid type or size.');
  const data = readFileSync(path);
  if (hash && digest(data) !== hash) throw new Error('Backup file failed integrity verification.');
  return data;
}

function exportedBlobs(db) {
  return db.prepare('SELECT DISTINCT hash,size FROM files ORDER BY hash').all().map(({ hash, size }) => {
    if (!validHash(hash) || !Number.isInteger(size) || size < 1 || size > maxFile) throw new Error('Invalid attachment metadata.');
    return { hash, size };
  });
}

function createDestination(destination) {
  if (existsSync(destination)) throw new Error('Destination already exists. Choose a new path.');
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  mkdirSync(destination, { mode: 0o700 });
}

export function backupWorkspace(db, root, destination) {
  destination = resolve(destination);
  createDestination(destination);
  try {
    const snapshot = join(destination, database);
    db.prepare('VACUUM INTO ?').run(snapshot);
    const copied = new DatabaseSync(snapshot);
    let schema;
    let blobs;
    try {
      copied.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM sessions; VACUUM;');
      schema = copied.prepare('PRAGMA user_version').get().user_version;
      blobs = exportedBlobs(copied);
    } finally {
      copied.close();
    }
    mkdirSync(join(destination, 'blobs'), { mode: 0o700 });
    for (const { hash, size } of blobs) {
      const data = checkFile(join(root, 'blobs', hash), maxFile, hash);
      if (data.length !== size) throw new Error('The attachment size differs from its metadata.');
      writeFileSync(join(destination, 'blobs', hash), data, { mode: 0o600, flush: true });
    }
    const databaseHash = digest(checkFile(snapshot, 512 * 1024 * 1024));
    const manifest = { version: 1, schema, createdAt: new Date().toISOString(), databaseHash, blobs };
    writeFileSync(join(destination, manifestName), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600, flush: true });
    return manifest;
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}

export function restoreWorkspace(backup, destination) {
  backup = resolve(backup);
  destination = resolve(destination);
  if (existsSync(destination)) throw new Error('Destination already exists. Choose a new path.');
  const manifest = JSON.parse(checkFile(join(backup, manifestName), 2 * 1024 * 1024).toString());
  if (manifest.version !== 1 || !validHash(manifest.databaseHash)) throw new Error('Unsupported backup manifest.');
  const databaseBytes = checkFile(join(backup, database), 512 * 1024 * 1024, manifest.databaseHash);
  createDestination(destination);
  try {
    const snapshotPath = join(destination, database);
    writeFileSync(snapshotPath, databaseBytes, { mode: 0o600, flush: true });
    const snapshot = new DatabaseSync(snapshotPath, { readOnly: true });
    let blobs;
    try {
      if (snapshot.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          snapshot.prepare('PRAGMA foreign_key_check').get() ||
          snapshot.prepare('PRAGMA user_version').get().user_version !== manifest.schema ||
          snapshot.prepare('SELECT 1 FROM sessions LIMIT 1').get()) {
        throw new Error('The database snapshot did not pass verification.');
      }
      blobs = exportedBlobs(snapshot);
    } finally {
      snapshot.close();
    }
    if (JSON.stringify(blobs) !== JSON.stringify(manifest.blobs)) throw new Error('Attachment inventory does not match the snapshot.');
    mkdirSync(join(destination, 'blobs'), { mode: 0o700 });
    for (const { hash, size } of blobs) {
      const data = checkFile(join(backup, 'blobs', hash), maxFile, hash);
      if (data.length !== size) throw new Error('The attachment size differs from its metadata.');
      writeFileSync(join(destination, 'blobs', hash), data, { mode: 0o600, flush: true });
    }
    copyFileSync(join(backup, manifestName), join(destination, 'restored-from.json'));
    return manifest;
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}
