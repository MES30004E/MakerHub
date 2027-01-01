# Backup, restore and deployment

## Backup and restore

Run `npm run admin -- backup /path/to/new-backup` with the same `MAKERHUB_DATA_DIR` as the server. The backup snapshots the workspace catalogue and each registered workshop, strips live sessions and copies referenced attachments including items in trash. Each workspace snapshot is consistent on its own. For a coordinated maintenance checkpoint, stop application writes while taking the backup. The manifest records schema version, database hash and each unique attachment’s hash and size. Original passwords are never stored in plaintext. The backup contains account password hashes and all private records and should be protected as private data.

Run `npm run admin -- restore /path/to/backup /path/to/new-workspace`. Restore checks the database digest, SQLite integrity and foreign keys, then verifies every attachment. You can trial the result on a different port. The command rejects existing destinations. A backup on the same SSD cannot recover from SSD failure. Copy verified backups to separate approved storage. Backup manifests detect accidental corruption. Authenticity depends on custody of the backup.

## Local filesystem

Use an internal disk with SQLite-compatible locking and durability. The external exFAT checkout is suitable for source files. Keep active SQLite, its WAL and attachment data in a dedicated directory on a verified filesystem. `MAKERHUB_DATA_DIR` selects the directory. To relocate a legacy store, back it up from the current directory, restore into a new path on the internal disk, then start with that new path. This preserves the old store for rollback.

## Private Compose setup

The compose file confines the host port to loopback. It mounts a dedicated named volume, drops Linux capabilities and runs Node as the image’s unprivileged user. Choose a different host port using `MAKERHUB_PUBLISHED_PORT` if 4178 is in use. Run these commands only on an approved Docker host and use a separate Compose project from the existing services.

```sh
docker compose -p makerhub build
docker compose -p makerhub run --rm makerhub node server/admin.mjs account owner owner
docker compose -p makerhub up -d --wait --wait-timeout 120
docker compose -p makerhub ps
curl --fail http://127.0.0.1:4178/api/health
```

If existing authorised SSH over the tailnet is already available, the owner can forward local port 4178 to the GS65’s loopback port 4178 and open the same localhost URL. A browser on the laptop then talks to the service through the encrypted SSH connection. This approach needs no public inbound endpoint and applies only to the owner. Approve and test a separate public friend ingress in a later phase.

## Online from the GS65

`deploy/gs65.sh` runs on the Mac and sends `deploy/server.sh` to the GS65. It asks for the server's password and never stores it. `.local/gs65.env`, which Git ignores, holds the server, the web address and the time zone. This repository is public, so keep those out of it.

| Command | What it does |
| --- | --- |
| `bash deploy/gs65.sh preview` | Checks the GS65 and lists the changes. Changes nothing. |
| `bash deploy/gs65.sh install` | Builds MakerHub there, creates the `owner` account, shows its password once and starts it privately. Run it again to update. |
| `bash deploy/gs65.sh open` | Points the DuckDNS name at the GS65 and shows MakerHub there over HTTPS. |
| `bash deploy/gs65.sh close` | Takes it offline. MakerHub keeps running privately. |
| `bash deploy/gs65.sh password` | Makes a new password, signs out every device, and clears passkeys, recovery codes, recovery email and the Google connection. For when you are locked out or the password leaked. |
| `bash deploy/gs65.sh google` | Saves the Google client ID and secret on the GS65 for the next install. |
| `bash deploy/gs65.sh mail` | Saves recovery email SMTP settings on the GS65 for the next install. |
| `bash deploy/gs65.sh status` | Shows the version, web address, newest backups and recent problems. |
| `bash deploy/gs65.sh remove` | Takes everything down. Records and backups stay in `/opt/makerhub/store`. |

- **Shared web server.** The `loz-caddy` container already owns port 443. MakerHub adds one `import` line to its settings and keeps its own settings in the container's data volume. `open` checks the settings before using them, restarts the container, and undoes its change if MakerHub does not come up or the other site answers differently. The map's own `open` command rewrites that file, which takes MakerHub offline until `bash deploy/gs65.sh open` is run again.
- **Address.** Passkeys work only at the web address they were made at. If the name changes, sign in with the password and add new ones.
- **Updates.** The old version stops and is backed up before the new one starts. If the new one does not answer, the script restores that backup, starts the old version and keeps the failed data in `data-failed-<version>`.
- **Backups.** A copy is made every night at 03:30 and the newest 14 are kept. They are on the same disk, so they do not protect against that disk failing.
- **Overview readings.** The owner dashboard shows available space on the workspace filesystem. The GS65 sets `MAKERHUB_BACKUP_DIR` to the mounted backup folder, and MakerHub uses timestamps from completed nightly and pre-install backup manifests. A restore rehearsal checks the backup contents.
- **Reach.** The address works only on networks with IPv6, and only while the GS65 is on.
- **Not used:** `compose.yaml` remains for a private setup. Its port forwarding can hide visitors' addresses, so do not put it online.

### Owner Google sign-in

1. Sign in to Google with the account you want to use for MakerHub. Create a [Personal mode OAuth client](https://console.cloud.google.com/auth/overview/personal) for a web application. Personal mode permits the Google account that creates the client. [Google's setup guide](https://support.google.com/cloud/answer/15544987#personal-mode-onboarding)
2. Register your exact MakerHub HTTPS address followed by `/api/google/callback` as an authorised redirect URI. The path has no trailing slash. [Google's redirect URI documentation](https://developers.google.com/identity/openid-connect/openid-connect#setredirecturi)
3. Run `bash deploy/gs65.sh open` with the updated script. It installs the Caddy rule that skips access logging for the Google callback. This rule uses Caddy 2.8 or later. [Caddy log_skip documentation](https://caddyserver.com/docs/caddyfile/directives/log_skip)
4. Run `bash deploy/gs65.sh google` and enter the client ID and secret at its prompts. The secret is hidden as you type. The script saves them in `/etc/makerhub/google.conf` and mounts the file read-only on each install. The Google credentials are outside the workspace backup.
5. Run `bash deploy/gs65.sh install`. The update backs up the workspace before migrating it to schema 18. Sign in with the MakerHub password and open **Settings → Sign-in → Connect Google**. After the connection is shown, sign out and try **Continue with Google**.

If you switch to a new Google client ID, sign in with your MakerHub password or passkey, disconnect the old Google connection and connect again. The GS65 must be reachable at the registered address to complete each Google sign-in.

### Recovery email

Use a dedicated sender mailbox with SMTP over TLS. For a small workshop using the existing DuckDNS address, a dedicated Gmail account can send with `smtp.gmail.com`, port `465`, the full Gmail address as the username and sender, and an app password entered without spaces. Google requires 2-Step Verification and only offers app passwords on eligible accounts. A transactional email service can use the same settings flow with its own SMTP credentials and verified sender. [Google app passwords](https://support.google.com/mail/answer/185833)

1. Run `bash deploy/gs65.sh mail` and enter the sender settings at its prompts. MakerHub hides the SMTP password and stores the settings in `/etc/makerhub/recovery-mail.conf`, outside the workspace backup. Port `465` uses TLS from the start. Port `587` requires STARTTLS.
2. Run `bash deploy/gs65.sh install` to mount the settings and enable recovery email. The update adds schema 20, so roll back to the pre-install backup if returning to an older build.
3. In **Settings → Sign-in**, choose **Add recovery email** and verify it with the code. From a private window, choose **Forgot your username or password?** and confirm your mailbox receives your username and a one-use reset link. This sends a real email to the address you provide.

For a non-GS65 install, point `MAKERHUB_SMTP_CONFIG` at a private file with five lines in this order. Enter the SMTP host, port, username, password and sender address.

### FreeCAD and Bambu Studio inside MakerHub

`bash deploy/gs65.sh install` sets these up, and there is nothing else to run. Open **Applications** in MakerHub as the owner and choose **Open FreeCAD**. The first start downloads the image, which can take several minutes. There is no tunnel, second password or certificate warning.

- **Addresses.** Each application has a name in front of MakerHub's own, `freecad.` and `bambu.`. DuckDNS sends every name under yours to the same place, so no new DuckDNS name is needed. MakerHub shows the application in a frame. MakerHub's own sign-in guards it.
- **Always open.** The main window always fills the stream and has no title bar, so nothing there closes or shrinks it, and it comes back if the application quits. Pop-ups keep a title bar with a close button. Bambu Studio draws its own window buttons as well. Its file windows open at a size that fits a laptop screen, with **MakerHub files** in their list of places. These settings apply the next time an application starts. Leaving the page, signing out or restarting the server does not stop it. Only **Stop** does. [Selkies window settings](https://docs.linuxserver.io/selkies/user-guide/configuration/), [hardening settings](https://docs.linuxserver.io/selkies/user-guide/security/)
- **Web pages.** Links in Bambu Studio open Firefox in front of it, on the server. **Close web page** in the bar closes Firefox and shows Bambu Studio again. FreeCAD's image has no web browser.
- **Files.** Both applications can open and save in `/config/shared`, and MakerHub uses the same folder. Next to a model in MakerHub, **Send to FreeCAD and Bambu Studio** puts a copy there. **Get from FreeCAD or Bambu Studio** attaches what you saved there, and **Import sliced 3MF** can read it for print time and filament. A file that is already there is never replaced: a different one with the same name gets a number. MakerHub adds files of up to 20 MiB. The folder is `/opt/makerhub-apps/exchange` on the server. MakerHub's backups do not include it or the applications' settings, but do include what you attach.
- **How it starts.** MakerHub cannot control Docker. It leaves a file in `/opt/makerhub/apps/wanted`, and `makerhub-apps`, a job on the server, starts or stops the matching application and writes the result in `/opt/makerhub/apps/state`. `bash deploy/gs65.sh status`, run on the Mac, shows what each one is doing and any problems.
- **First update from the Terminal version.** Save your work and press Return in that Terminal window first. The installer stops this step if a session is still open, and MakerHub itself still updates. Earlier files and settings carry over.

An IPv6 connection is needed, as for the rest of the site. GPU acceleration, direct NAS access and the connection to the P2S still need their own checks.

### Practise a restore on the GS65

```bash
bash deploy/gs65.sh rehearse
```

This proves that a backup works on the server itself. It restores the newest finished backup into a temporary folder with the installed MakerHub version, starts a second MakerHub from it, checks that it answers and still asks for a sign-in, counts what it holds, and removes it all. The second MakerHub has no network and no port, and the live records are never connected to it. The live site keeps running. It needs no update first.

### A copy of the newest backup on the Mac

Until [the NAS copy](plans/nas-backup.md) exists, run this on the Mac now and then, and before anything risky:

```bash
bash deploy/gs65.sh fetch
```

It asks for the server password like the other commands. It copies the newest finished backup, restores it into a temporary folder, opens it, says how many projects, requests, stock items and files it holds, and removes the temporary folder. Only a backup that passes is kept, in the folder named by `MAKERHUB_BACKUPS` in `.local/gs65.env`. Without that setting it is a `MakerHub backups` folder beside this project folder. The working files go there too, so nothing large lands on the Mac's internal disk. Git never sees them. It warns when the newest backup is two or more days old.

It changes nothing on the server and needs no update there first. Nothing is deleted from the Mac except an earlier copy of the same backup. The copies hold friends' names and contact details and are not encrypted, so anyone who can open the drive can read them. Remove old ones when they are not needed.

To go back to one of them, stop MakerHub and restore it into a new folder with `npm run admin -- restore <backup> <new folder>`.

## Upgrade and rollback

1. Take and verify a backup with the current release. Record its Git revision.
2. Build the candidate image. Run it using a restored copy in a disposable Compose project, then verify login, files and key workflows.
3. Stop the prior MakerHub container. Start the candidate on the original dedicated volume and check its health.
4. For rollback after a schema change, stop the candidate. Start the prior image with the verified pre-upgrade snapshot restored to a new volume. Keep the candidate volume available for recovery of changes since the backup.

## Local Compose qualification

Docker Engine 29.10.2 and Compose 5.8.1 ran in an isolated ARM64 Ubuntu 24.04 guest with an ext4 data disk. Both images built from their Git archives. The rehearsal seeded `96b137d` (SQLite schema 10), restarted it, and stopped writes before taking its backup. The backup was restored into two independent named volumes. Candidate `90ad365` was tested against one restored copy and then upgraded the original volume to schema 12. The prior image started from the other pre-upgrade restore at schema 10.

Owner and requester sign-in, secondary-workshop membership, project identifiers, private attachment bytes and stock reservations survived each relevant step. Restored workspaces required new sessions. SQLite integrity and foreign keys passed before the upgrade, after the upgrade and after rollback. The candidate image included the compiled workbook worker. All running services were healthy and had a loopback port, UID 1000, a read-only root, dropped capabilities and the configured restart policy.

The rehearsal used synthetic data and ARM64 images. Validate the native GS65 architecture, actual data volume and private connection on an approved maintenance window before moving workshop data.
