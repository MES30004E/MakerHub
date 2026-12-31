# Second backup on the Synology NAS

Status: proposed on 1 January 2027. Nothing is built or set up. It needs the owner's approval and the answers under **Needed from the owner**.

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
| **The GS65 copies to a shared folder on the NAS (SMB).** Recommended | Works on every Synology. Set up with a few clicks in DSM: one folder and one account that can open only that folder. | The GS65 holds that account's password, so someone who broke into it could delete the copies. Snapshots on the NAS cover this. |
| The GS65 sends with rsync over SSH | Resumes well and uses a key. | DSM lets only administrators use SSH. A limited account can reportedly use rsync with a key, but only after making it an administrator for a while and changing files by hand. Synology does not document that. |
| The NAS fetches the backups with Active Backup for Business | The GS65 holds nothing that opens the NAS, and the NAS keeps versions itself. | Only on 64-bit Intel or AMD models with Btrfs. Needs a new login on the GS65 that can read the backups. |

Sources: [DSM rsync](https://kb.synology.com/en-global/DSM/help/DSM/AdminCenter/file_rsync?version=7), [Active Backup requirements](https://kb.synology.com/en-global/DSM/help/ActiveBackup/activebackup_business_requireandlimit), [immutable snapshots](https://kb.synology.com/DSM/tutorial/what_is_an_immutable_snapshot).

## Design

1. **On the NAS, by the owner.** A shared folder `makerhub-backup`, and an account `makerhub-backup` that can read and write that folder and nothing else. If the model supports them, daily snapshots of the folder kept for 14 days, locked against deletion where DSM offers it (DSM 7.2 or later on supported models). A fixed address for the NAS in the router.
2. **Setting it up.** `bash deploy/gs65.sh nas` asks for the NAS address, account and password in Terminal. They go in a root-only file on the GS65. It refuses anything but encrypted SMB 3, does a trial copy and says whether it worked. `nas-off` removes the file and the job, and leaves the copies.
3. **The copy.** A systemd job runs after the nightly backup. It mounts the folder only while it works, copies the newest finished `daily-…` backup under a temporary name, compares every file with the backup's manifest, and only then gives it its real name. The MakerHub container never sees the NAS or its password.
4. **How many.** 30 daily copies and 12 monthly ones on the NAS. The GS65 keeps its 14. Attachments are limited to 512 MiB for each workspace, so one workspace needs about 22 GB at the very most, and far less today.
5. **Dashboard.** The job writes the time of the last checked copy to a small file that MakerHub can only read.
6. **Practice restore.** `bash deploy/gs65.sh rehearse` restores the newest NAS copy into a temporary folder with the existing restore checks, reports the number of records and files, and removes the temporary folder.

## What it does not cover

- The copies are not encrypted on the NAS. They hold friends' names, contact details and requests, and password hashes, but no signed-in sessions. A lost key would make encrypted copies useless, so access to the folder is limited instead.
- FreeCAD and Bambu Studio files that were never attached in MakerHub, and those applications' settings.
- The Google sign-in settings and the DuckDNS token, which are entered again on a new server.
- Fire, theft or anything else that takes both machines. A copy outside the home is a later step.

## Checks before it counts as done

- Tests with stand-ins: NAS off, wrong password, full disk, a copy cut off half way, a damaged file, and old copies removed only after a good new one.
- On the GS65: a real copy, the age on the Overview, a practice restore, and the NAS switched off for one night's copy.

## Needed from the owner

1. The NAS model and DSM version, which decide whether snapshots can be locked.
2. The NAS address on the home network.
3. Approval to build this, then to run it on the GS65.
