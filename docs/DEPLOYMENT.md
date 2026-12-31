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
| `bash deploy/gs65.sh password` | Makes a new password, signs out every device, and clears passkeys, recovery codes and the Google connection. For when you are locked out or the password leaked. |
| `bash deploy/gs65.sh google` | Saves the Google client ID and secret on the GS65 for the next install. |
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

### Private Bambu Studio and FreeCAD sessions

Run the launcher from the MakerHub checkout on the Mac. It uses the known GS65 SSH host in `.local/gs65.env`. Keep the terminal open while you use the desktop. The launcher requires Docker Engine 28 or later because older releases can expose loopback-published ports to peers on the same network. Bambu Studio's pinned image is available for x86-64 Linux. FreeCAD's pinned image also supports ARM64. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/#publishing-ports)

| Application | Start from the Mac | Address to save in MakerHub → Applications |
| --- | --- | --- |
| FreeCAD | `bash deploy/gs65-apps.sh freecad open` | `https://127.0.0.1:4242/` |
| Bambu Studio | `bash deploy/gs65-apps.sh bambustudio open` | `https://127.0.0.1:4241/` |

1. Enter the GS65 SSH and sudo passwords if prompted. On the first run of each desktop, enter and confirm a separate browser password at the hidden prompts. The server keeps it in a root-only file outside the MakerHub workspace.
2. Wait for the ready message and open the address it prints in Chrome on the Mac running the tunnel. The desktop image uses a self-signed certificate. Chrome may show a certificate warning at that exact loopback address. Sign in as `makerhub` using the desktop's browser password. [LinuxServer Bambu Studio](https://docs.linuxserver.io/images/docker-bambustudio/), [LinuxServer FreeCAD](https://docs.linuxserver.io/images/docker-freecad/)
3. Use **Files** in the desktop's browser sidebar to upload or download designs. In either desktop, open and save them under `/config/shared`. For files in MakerHub, download from MakerHub first, or upload the result in MakerHub when it is ready. The exchange folder on the GS65 is shared by the two desktops and is separate from MakerHub records and attachments. It and the desktop settings persist across sessions. MakerHub workspace backups do not include them.
4. Save your work and press Enter in the terminal to stop the desktop. If the tunnel was interrupted, use `bash deploy/gs65-apps.sh freecad status` or `bash deploy/gs65-apps.sh freecad stop`. Substitute `bambustudio` for Bambu Studio.

FreeCAD starts in app-only mode with its main window locked maximised. The stream hides its minimise and restore buttons. FreeCAD's dialogs open at their normal sizes, and the **Files** sidebar is available. To apply the setting to a session that is already running, save your work, press Enter in its launcher terminal, and run `bash deploy/gs65-apps.sh freecad open` again. [Selkies window manager](https://docs.linuxserver.io/selkies/components/selkies-desktop/)

If an older FreeCAD session or a minimised Bambu Studio window leaves a blank stream, click the blank area, then press **Option+Tab** on the Mac. With a mouse, middle-click the blank area and select the application from the window list. [Selkies window controls](https://docs.linuxserver.io/selkies/user-guide/web-client/#inside-a-single-app-container)

To replace a rejected or forgotten desktop password, save your work and stop the desktop. Run `bash deploy/gs65-apps.sh freecad password`, then start it with `open` and use the new password in Chrome. For Bambu Studio, substitute `bambustudio`.

These sessions start on demand and use SSH loopback forwarding. Each desktop runs in its own container with sharing disabled and a separate password. Selkies reads the credential from a read-only copy accessible to the desktop process for that session. Before reporting that the desktop is ready, the launcher checks that the loopback endpoint rejects anonymous requests and accepts the saved credentials. The MakerHub website uses its current public address. Direct NAS access, GPU acceleration and P2S connectivity still need their own checks. [Selkies password file setting](https://docs.linuxserver.io/selkies/user-guide/configuration/#server-and-diagnostics)

## Upgrade and rollback

1. Take and verify a backup with the current release. Record its Git revision.
2. Build the candidate image. Run it using a restored copy in a disposable Compose project, then verify login, files and key workflows.
3. Stop the prior MakerHub container. Start the candidate on the original dedicated volume and check its health.
4. For rollback after a schema change, stop the candidate. Start the prior image with the verified pre-upgrade snapshot restored to a new volume. Keep the candidate volume available for recovery of changes since the backup.

## Local Compose qualification

Docker Engine 29.10.2 and Compose 5.8.1 ran in an isolated ARM64 Ubuntu 24.04 guest with an ext4 data disk. Both images built from their Git archives. The rehearsal seeded `96b137d` (SQLite schema 10), restarted it, and stopped writes before taking its backup. The backup was restored into two independent named volumes. Candidate `90ad365` was tested against one restored copy and then upgraded the original volume to schema 12. The prior image started from the other pre-upgrade restore at schema 10.

Owner and requester sign-in, secondary-workshop membership, project identifiers, private attachment bytes and stock reservations survived each relevant step. Restored workspaces required new sessions. SQLite integrity and foreign keys passed before the upgrade, after the upgrade and after rollback. The candidate image included the compiled workbook worker. All running services were healthy and had a loopback port, UID 1000, a read-only root, dropped capabilities and the configured restart policy.

The rehearsal used synthetic data and ARM64 images. Validate the native GS65 architecture, actual data volume and private connection on an approved maintenance window before moving workshop data.
