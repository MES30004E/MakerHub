import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { openWorkspace } from './db.mjs';
import { childIds, childRoot } from './workshops.mjs';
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

function snapshotDatabase(db, root, destination) {
  const snapshot = join(destination,database);
  db.prepare('VACUUM INTO ?').run(snapshot);
  const copied = new DatabaseSync(snapshot);
  let schema, blobs, children;
  try {
    copied.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM sessions; VACUUM;');
    schema = copied.prepare('PRAGMA user_version').get().user_version;
    blobs = exportedBlobs(copied);
    children = childIds(copied);
  } finally {
    copied.close();
  }
  transferBlobs(root,destination,blobs);
  const databaseHash = digest(checkFile(snapshot,512 * 1024 * 1024));
  return { children, manifest:{ version:1,schema,createdAt:new Date().toISOString(),databaseHash,blobs } };
}

function transferBlobs(source,destination,blobs) {
  mkdirSync(join(destination,'blobs'),{ mode:0o700 });
  for (const { hash,size } of blobs) {
    const data = checkFile(join(source,'blobs',hash),maxFile,hash);
    if (data.length !== size) throw new Error('The attachment size differs from its metadata.');
    writeFileSync(join(destination,'blobs',hash),data,{ mode:0o600,flush:true });
  }
}

function writeManifest(directory,manifest) {
  writeFileSync(join(directory,manifestName),JSON.stringify(manifest,null,2) + '\n',{ mode:0o600,flush:true });
}

function readManifest(directory) {
  const manifest = JSON.parse(checkFile(join(directory,manifestName),2 * 1024 * 1024).toString());
  if (![1,2].includes(manifest.version) || !validHash(manifest.databaseHash)) throw new Error('Unsupported backup manifest.');
  return manifest;
}

/** Reads the latest completed GS65 backup without opening its database or attachments. */
export function managedBackupStatus(directory, now = Date.now()) {
  if (!directory) return { state:'unconfigured' };
  let folders;
  try {
    folders = readdirSync(directory,{ withFileTypes:true }).filter(entry =>
      entry.isDirectory() && /^(?:daily-\d{8}-\d{6}|before-\d{14})$/.test(entry.name)
    ).map(entry => entry.name);
  } catch (error) {
    return { state:error.code === 'ENOENT' ? 'none' : 'unavailable' };
  }
  let latest = -Infinity;
  for (const name of folders) {
    const folder = join(directory,name);
    try {
      const { createdAt } = readManifest(folder);
      const time = Date.parse(createdAt);
      if (Number.isFinite(time) && time <= now && time > latest && lstatSync(join(folder,database)).isFile()) latest = time;
    } catch {
      // A backup under construction has no published manifest yet.
    }
  }
  if (!Number.isFinite(latest)) return { state:'none' };
  return { state:'ready',completedAt:new Date(latest).toISOString(),ageSeconds:Math.floor((now - latest)/1000) };
}

export function backupWorkspace(db, root, destination) {
  destination = resolve(destination);
  createDestination(destination);
  try {
    const { children,manifest } = snapshotDatabase(db,root,destination);
    const workshops = children.map(id => {
      const source = childRoot(root,id);
      const target = childRoot(destination,id);
      const child = new DatabaseSync(join(source,database),{ readOnly:true });
      try {
        createDestination(target);
        const backup = snapshotDatabase(child,source,target);
        if (backup.children.length) throw new Error('Invalid nested workspace catalogue.');
        writeManifest(target,backup.manifest);
        return { id,databaseHash:backup.manifest.databaseHash };
      } finally {
        child.close();
      }
    });
    const bundle = { ...manifest,version:2,workshops };
    writeManifest(destination,bundle);
    return bundle;
  } catch (error) {
    rmSync(destination,{ recursive:true,force:true });
    throw error;
  }
}

function restoreDatabase(backup,destination,manifest) {
  const databaseBytes = checkFile(join(backup,database),512 * 1024 * 1024,manifest.databaseHash);
  const snapshotPath = join(destination,database);
  writeFileSync(snapshotPath,databaseBytes,{ mode:0o600,flush:true });
  const snapshot = new DatabaseSync(snapshotPath,{ readOnly:true });
  let blobs, children;
  try {
    if (snapshot.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        snapshot.prepare('PRAGMA foreign_key_check').get() ||
        snapshot.prepare('PRAGMA user_version').get().user_version !== manifest.schema ||
        snapshot.prepare('SELECT 1 FROM sessions LIMIT 1').get()) {
      throw new Error('The database snapshot did not pass verification.');
    }
    blobs = exportedBlobs(snapshot);
    children = childIds(snapshot);
  } finally {
    snapshot.close();
  }
  if (JSON.stringify(blobs) !== JSON.stringify(manifest.blobs)) throw new Error('Attachment inventory does not match the snapshot.');
  transferBlobs(backup,destination,blobs);
  copyFileSync(join(backup,manifestName),join(destination,'restored-from.json'));
  return children;
}

export function restoreWorkspace(backup, destination) {
  backup = resolve(backup);
  destination = resolve(destination);
  if (existsSync(destination)) throw new Error('Destination already exists. Choose a new path.');
  const manifest = readManifest(backup);
  createDestination(destination);
  try {
    const children = restoreDatabase(backup,destination,manifest);
    const entries = manifest.version === 1 ? [] : manifest.workshops;
    if (!Array.isArray(entries) || JSON.stringify(entries.map(entry => entry.id)) !== JSON.stringify(children)) {
      throw new Error('Workspace catalogue does not match the backup.');
    }
    for (const { id,databaseHash } of entries) {
      const source = childRoot(backup,id);
      const target = childRoot(destination,id);
      const child = readManifest(source);
      if (child.version !== 1 || child.databaseHash !== databaseHash) throw new Error('Workspace snapshot differs from the backup catalogue.');
      createDestination(target);
      if (restoreDatabase(source,target,child).length) throw new Error('Invalid nested workspace catalogue.');
    }
    return manifest;
  } catch (error) {
    rmSync(destination,{ recursive:true,force:true });
    throw error;
  }
}

/** Restores a backup into a temporary folder, opens it as MakerHub would, says what it holds and removes the folder. */
export function rehearseRestore(backup) {
  const folder = mkdtempSync(join(tmpdir(),'makerhub-rehearsal-'));
  try {
    const restored = join(folder,'restored');
    const manifest = restoreWorkspace(backup,restored);
    const counts = { projects:0,requests:0,inventory:0,files:0 };
    let owners = 0;
    for (const root of [restored,...(manifest.workshops ?? []).map(({ id }) => childRoot(restored,id))]) {
      const db = openWorkspace(root);
      try {
        for (const table of Object.keys(counts)) counts[table] += db.prepare('SELECT count(*) AS total FROM ' + table).get().total;
        owners += db.prepare("SELECT count(*) AS total FROM accounts WHERE role='owner'").get().total;
      } finally { db.close(); }
    }
    if (!owners) throw new Error('The backup has no owner account to sign in with.');
    return { createdAt:manifest.createdAt,...counts };
  } finally {
    rmSync(folder,{ recursive:true,force:true });
  }
}
