#!/bin/bash
# Puts MakerHub on the home server and online. Run it on this Mac:
#   bash deploy/gs65.sh preview   check the server and list the changes; changes nothing
#   bash deploy/gs65.sh install   send this folder's MakerHub and start it privately; run again to update
#   bash deploy/gs65.sh open      show it at the web address
#   bash deploy/gs65.sh close     take it offline
#   bash deploy/gs65.sh password  make a new password, sign out every device and clear saved sign-in methods
#   bash deploy/gs65.sh google    save your Google client settings for the next install
#   bash deploy/gs65.sh mail      save your SMTP settings for the next install
#   bash deploy/gs65.sh status    show what is running
#   bash deploy/gs65.sh fetch     copy the newest backup to this Mac and check that it can be restored
#   bash deploy/gs65.sh rehearse  practise a restore on the server, without touching the live records
#   bash deploy/gs65.sh remove    take it down; records and backups stay on the server
# .local/gs65.env, which Git ignores, holds MAKERHUB_SERVER (user@address), MAKERHUB_SITE (name.duckdns.org)
# and MAKERHUB_TIMEZONE (such as Asia/Singapore). MAKERHUB_BACKUPS, if set, is the folder fetch keeps its copies in.
set -euo pipefail
cd "$(dirname "$0")/.."
command=${1:-}
case $command in preview|install|open|close|password|google|mail|status|fetch|rehearse|remove) ;; *) sed -n '2,15s/^# \{0,1\}//p' deploy/gs65.sh; exit 1 ;; esac
[ -f .local/gs65.env ] || { echo "STOPPED: .local/gs65.env is missing."; exit 1; }
. .local/gs65.env
: "${MAKERHUB_SERVER:?is missing from .local/gs65.env}" "${MAKERHUB_SITE:?is missing from .local/gs65.env}" "${MAKERHUB_TIMEZONE:?is missing from .local/gs65.env}"
if [ "$command" = fetch ] && ! node -e "import('./server/backup.mjs').catch(() => process.exit(1))" 2>/dev/null; then
  echo "STOPPED: this Mac needs Node 24 and this folder's packages to check a backup. Run npm install here first."; exit 1
fi
# Without that setting, beside this folder, so copies use its drive and Git never sees them.
kept=${MAKERHUB_BACKUPS:-$(cd .. && pwd -P)/MakerHub backups}
if [ "$command" = fetch ] && [ ! -d "$(dirname "$kept")" ]; then echo "STOPPED: $(dirname "$kept") is missing. Is its drive connected?"; exit 1; fi
work=$(mktemp -d -t mh)
scratch=
connection=(-o ControlPath="$work/s" -o ControlMaster=auto -o ControlPersist=600)
finish() {
  # The copy made for collecting is removed even after a problem, over the connection that is already open.
  if [ "$command" = fetch ] && ssh "${connection[@]}" -O check "$MAKERHUB_SERVER" 2>/dev/null; then
    ssh "${connection[@]}" -o BatchMode=yes "$MAKERHUB_SERVER" 'rm -f makerhub-upload/backup.tar' || echo "WARNING: remove makerhub-upload/backup.tar from the server's home folder."
  fi
  ssh "${connection[@]}" -O exit "$MAKERHUB_SERVER" 2>/dev/null || true
  rm -rf "$work" ${scratch:+"$scratch"}
}
trap finish EXIT
stamp=$(date +%Y%m%d%H%M%S)

cp deploy/server.sh "$work/server.sh"
files=(server.sh)
if [ "$command" = install ]; then
  # Only files Git knows about or would accept, so private folders and macOS leftovers stay here.
  git ls-files -co --exclude-standard -- Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts web shared server scripts/local-ocr.mjs |
    while IFS= read -r file; do if [ -f "$file" ]; then printf '%s\n' "$file"; fi; done > "$work/list"
  COPYFILE_DISABLE=1 tar --no-xattrs -czf "$work/source.tar.gz" -T "$work/list"
  cp deploy/apps.sh "$work/apps.sh"
  files+=(source.tar.gz apps.sh)
fi
echo "== Connecting. The first password is for the server's sign-in; sudo then asks for it again."
COPYFILE_DISABLE=1 tar --no-xattrs -C "$work" -cf - "${files[@]}" | ssh "${connection[@]}" "$MAKERHUB_SERVER" 'umask 077; mkdir -p makerhub-upload && tar -C makerhub-upload -xf -'
ssh -t "${connection[@]}" "$MAKERHUB_SERVER" "bash makerhub-upload/server.sh $command $MAKERHUB_SITE $stamp $MAKERHUB_TIMEZONE"
[ "$command" = fetch ] || exit 0

# Working files go beside the copies, so they use the same drive.
umask 077
stop() { echo "STOPPED: $1. Copies fetched earlier were not touched."; exit 1; }
mkdir -p "$kept" && chmod 700 "$kept"
scratch=$(mktemp -d "$kept/.working.XXXXXXXX")
mkdir "$scratch/incoming"
echo "== Copying the newest backup"
ssh "${connection[@]}" "$MAKERHUB_SERVER" 'cat makerhub-upload/backup.tar' > "$scratch/backup.tar" || stop "the copy was cut off"
tar -C "$scratch/incoming" -xf "$scratch/backup.tar" || stop "the copy is incomplete"
rm -f "$scratch/backup.tar"
name=$(ls "$scratch/incoming")
[[ $name =~ ^(daily|before)-[0-9-]+$ ]] || stop "the server sent something unexpected"
echo "== Practising a restore from the copy"
TMPDIR="$scratch" node server/admin.mjs check "$scratch/incoming/$name" || stop "the backup did not pass its checks"
if [ -e "$kept/$name" ]; then mv "$kept/$name" "$scratch/replaced"; fi
mv "$scratch/incoming/$name" "$kept/$name" || { if [ -e "$scratch/replaced" ]; then mv "$scratch/replaced" "$kept/$name"; fi; stop "the copy could not be saved"; }
rm -rf "$scratch"
echo "== Saved: $kept/$name"
echo "It holds friends' names and contact details. Copies here: $(ls "$kept" | wc -l | tr -d ' '), using $(du -sh "$kept" | cut -f1 | tr -d ' ')."
