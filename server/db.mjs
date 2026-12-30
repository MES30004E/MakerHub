import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function atomic(db, action, { deferred = false } = {}) {
  db.exec(deferred ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openWorkspace(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, 'blobs'), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, 'makerhub.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
    const directory = new URL('./migrations/', import.meta.url);
    const migrations = readdirSync(directory).filter(name => /^\d+_[\w-]+\.sql$/.test(name)).sort();
    atomic(db, () => {
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (version > migrations.length) throw new Error('Workspace schema is newer than this MakerHub release.');
      for (const [index, file] of migrations.entries()) {
        if (index < version) continue;
        if (Number(file.split('_')[0]) !== index + 1) throw new Error('Migration sequence is invalid.');
        db.exec(readFileSync(new URL(file, directory), 'utf8'));
        db.exec('PRAGMA user_version=' + (index + 1));
      }
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
