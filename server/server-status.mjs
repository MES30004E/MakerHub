import { statfsSync } from 'node:fs';
import { managedBackupStatus } from './backup.mjs';

function storageStatus(root) {
  try {
    const { blocks,bsize,bavail } = statfsSync(root);
    const capacity = blocks * bsize;
    const available = bavail * bsize;
    if (Number.isSafeInteger(capacity) && Number.isSafeInteger(available) && capacity > 0 && available >= 0 && available <= capacity) {
      return { capacity,available };
    }
  } catch {
    // If the storage is temporarily unavailable, leave the reading unknown.
  }
  return null;
}

export function serverStatus(root,backupDirectory) {
  return { storage:storageStatus(root),backup:managedBackupStatus(backupDirectory) };
}
