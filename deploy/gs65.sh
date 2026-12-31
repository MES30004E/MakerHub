#!/bin/bash
# Puts MakerHub on the home server and online. Run it on this Mac:
#   bash deploy/gs65.sh preview   check the server and list the changes; changes nothing
#   bash deploy/gs65.sh install   send this folder's MakerHub and start it privately; run again to update
#   bash deploy/gs65.sh open      show it at the web address
#   bash deploy/gs65.sh close     take it offline
#   bash deploy/gs65.sh password  make a new password, sign out every device and clear saved sign-in methods
#   bash deploy/gs65.sh google    save your Google client settings for the next install
#   bash deploy/gs65.sh status    show what is running
#   bash deploy/gs65.sh remove    take it down; records and backups stay on the server
# .local/gs65.env, which Git ignores, holds MAKERHUB_SERVER (user@address), MAKERHUB_SITE (name.duckdns.org)
# and MAKERHUB_TIMEZONE (such as Asia/Singapore).
set -euo pipefail
cd "$(dirname "$0")/.."
command=${1:-}
case $command in preview|install|open|close|password|google|status|remove) ;; *) sed -n '2,12s/^# \{0,1\}//p' deploy/gs65.sh; exit 1 ;; esac
[ -f .local/gs65.env ] || { echo "STOPPED: .local/gs65.env is missing."; exit 1; }
. .local/gs65.env
: "${MAKERHUB_SERVER:?is missing from .local/gs65.env}" "${MAKERHUB_SITE:?is missing from .local/gs65.env}" "${MAKERHUB_TIMEZONE:?is missing from .local/gs65.env}"
work=$(mktemp -d -t mh)
connection=(-o ControlPath="$work/s" -o ControlMaster=auto -o ControlPersist=600)
trap 'ssh "${connection[@]}" -O exit "$MAKERHUB_SERVER" 2>/dev/null || true; rm -rf "$work"' EXIT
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
