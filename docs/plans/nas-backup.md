# Second backup on the Synology NAS

Status: on hold, planning only. The owner believes the NAS is a DS223j and does not have an administrator account on it yet. Nothing is built or set up. Written on 1 January 2027.

## Why

Every backup is on the GS65's own disk, so one failed disk loses the records and all their backups. This is the last safety step in 0.4.0 before real records go in, together with a practice restore.

## What the owner gets

- Each night, after the GS65's own backup, a copy goes to the NAS and is checked file by file.
- The Overview shows how old the NAS copy is, next to the existing backup age, and says so when it is more than two days old.
- One command does a practice restore from the NAS copy, without touching the live records.
- If the NAS is off, MakerHub and its own backup carry on. The copy is tried again every hour.

## Ways to do it

| Way | For | Against |
| --- | --- | --- |
| **The GS65 copies to a shared folder on the NAS (SMB).** Recommended | Works on every Synology. Set up with a few clicks in DSM: one folder and one account that can open only that folder. | The GS65 holds that account's password, so someone who broke into it could delete the copies. Snapshots on the NAS cover this, because that account cannot remove them. |
| The GS65 sends with rsync over SSH | Resumes well and uses a key. | DSM lets only administrators use SSH. A limited account can reportedly use rsync with a key, but only after making it an administrator for a while and changing files by hand. Synology does not document that. |
| The NAS fetches the backups with Active Backup for Business | The GS65 holds nothing that opens the NAS, and the NAS keeps versions itself. | **Not possible on a DS223j.** It needs a 64-bit Intel or AMD model, and the DS223j has a Realtek ARM processor. |

Sources: [DSM rsync](https://kb.synology.com/en-global/DSM/help/DSM/AdminCenter/file_rsync?version=7), [Active Backup requirements](https://kb.synology.com/en-global/DSM/help/ActiveBackup/activebackup_business_requireandlimit), [DS223j specifications](https://www.synology.com/en-global/products/DS223j), [models with locked snapshots](https://kb.synology.com/en-us/DSM/tutorial/which_synology_nas_models_support_WriteOnce_and_secure_snapshots).

## Design

1. **On the NAS, by its administrator.** See the list below.
2. **Setting it up.** `bash deploy/gs65.sh nas` asks for the NAS address, account and password in Terminal. They go in a root-only file on the GS65. It refuses anything but encrypted SMB 3, does a trial copy and says whether it worked. `nas-off` removes the file and the job, and leaves the copies.
3. **The copy.** A systemd job runs after the nightly backup. It mounts the folder only while it works, copies the newest finished `daily-…` backup under a temporary name, compares every file with the backup's manifest, and only then gives it its real name. The MakerHub container never sees the NAS or its password.
4. **How many.** 30 daily copies and 12 monthly ones on the NAS. The GS65 keeps its 14. Attachments are limited to 512 MiB for each workspace, so one workspace needs about 22 GB at the very most, and far less today.
5. **Dashboard.** The job writes the time of the last checked copy to a small file that MakerHub can only read.
6. **Practice restore.** `bash deploy/gs65.sh rehearse` restores the newest NAS copy with `admin.mjs check`, which already does this for the Mac copy.

## For the NAS administrator

The owner can pass this on. They do not need to be an administrator themselves.

1. A shared folder called `makerhub-backup`, on a Btrfs volume if there is one, with at least 25 GB free.
2. An ordinary account called `makerhub-backup`, not in the administrators group. It can read and write that folder, has no access to any other, and is allowed SMB only.
3. SMB turned on, with SMB 3 allowed and encryption available.
4. With DSM 7.2 or later and a Btrfs volume: Snapshot Replication installed, with one snapshot of the folder a day, kept for 14 days.
5. A fixed address for the NAS on the home network.

A DS223j has Btrfs and snapshots only from DSM 7.2. Volumes made as ext4 have no snapshots, and DSM cannot convert them in place. Do not remake a volume for this: the copies still work without snapshots, with less protection if the GS65 is broken into. A DS223j is not on Synology's list for snapshots locked against administrators.

## What it does not cover

- The copies are not encrypted on the NAS. They hold friends' names, contact details and requests, and password hashes, but no signed-in sessions. A lost key would make encrypted copies useless, so access to the folder is limited instead.
- FreeCAD and Bambu Studio files that were never attached in MakerHub, and those applications' settings.
- The Google sign-in settings and the DuckDNS token, which are entered again on a new server.
- Fire, theft or anything else that takes both machines. A copy outside the home is a later step.

## Checks before it counts as done

- Tests with stand-ins: NAS off, wrong password, full disk, a copy cut off half way, a damaged file, and old copies removed only after a good new one.
- On the GS65: a real copy, the age on the Overview, a practice restore, and the NAS switched off for one night's copy.

## Needed from the owner

1. Someone with administrator access to the NAS to do the list above.
2. The DSM version, whether the volume is Btrfs or ext4, and the NAS address on the home network. The model still needs confirming.
3. Approval to build this, then to run it on the GS65.

## Until then

Every backup is still on the GS65's one disk, unless a copy has been fetched to the Mac. `bash deploy/gs65.sh fetch` covers the gap without the NAS when the owner runs it. It [copies the newest backup to the Mac and proves it can be restored](../DEPLOYMENT.md#a-copy-of-the-newest-backup-on-the-mac). It is only as recent as the last time it was run.
