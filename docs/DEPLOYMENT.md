# Local backup and GS65 deployment preparation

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

## Upgrade and rollback

1. Take and verify a backup with the current release. Record its Git revision.
2. Build the candidate image. Run it using a restored copy in a disposable Compose project, then verify login, files and key workflows.
3. Stop the prior MakerHub container. Start the candidate on the original dedicated volume and check its health.
4. For rollback after a schema change, stop the candidate. Start the prior image with the verified pre-upgrade snapshot restored to a new volume. Keep the candidate volume available for recovery of changes since the backup.

## Local Compose qualification

Docker Engine 29.10.2 and Compose 5.8.1 ran in an isolated ARM64 Ubuntu 24.04 guest with an ext4 data disk. Both images built from their Git archives. The rehearsal seeded `96b137d` (SQLite schema 10), restarted it, and stopped writes before taking its backup. The backup was restored into two independent named volumes. Candidate `90ad365` was tested against one restored copy and then upgraded the original volume to schema 12. The prior image started from the other pre-upgrade restore at schema 10.

Owner and requester sign-in, secondary-workshop membership, project identifiers, private attachment bytes and stock reservations survived each relevant step. Restored workspaces required new sessions. SQLite integrity and foreign keys passed before the upgrade, after the upgrade and after rollback. The candidate image included the compiled workbook worker. All running services were healthy and had a loopback port, UID 1000, a read-only root, dropped capabilities and the configured restart policy.

The rehearsal used synthetic data and ARM64 images. Validate the native GS65 architecture, actual data volume and private connection on an approved maintenance window before moving workshop data.
