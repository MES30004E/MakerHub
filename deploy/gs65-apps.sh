#!/bin/bash
# Run one workshop desktop on the GS65 through a private SSH tunnel.
set -euo pipefail
cd "$(dirname "$0")/.."

app=${1:-}
action=${2:-}
case $action in
  open|status|stop|password) ;;
  *) echo "Usage: bash deploy/gs65-apps.sh {bambustudio|freecad} {open|status|stop|password}" >&2; exit 1 ;;
esac
port=$(bash deploy/app-server.sh "$app" port)
[ -f .local/gs65.env ] || { echo "STOPPED: .local/gs65.env is missing." >&2; exit 1; }
. .local/gs65.env
: "${MAKERHUB_SERVER:?is missing from .local/gs65.env}" "${MAKERHUB_TIMEZONE:?is missing from .local/gs65.env}"
[[ $MAKERHUB_TIMEZONE =~ ^[A-Za-z0-9_+/-]+$ ]] || { echo "STOPPED: invalid server time zone." >&2; exit 1; }

work=$(mktemp -d /tmp/mh-app.XXXXXXXX)
connection=(-o ControlPath="$work/s" -o ControlMaster=auto -o ControlPersist=60
  -o StrictHostKeyChecking=yes -o ForwardAgent=no -o ForwardX11=no
  -o ServerAliveInterval=15 -o ServerAliveCountMax=2)
trap 'ssh "${connection[@]}" -O exit -- "$MAKERHUB_SERVER" 2>/dev/null || true; rm -rf "$work"' EXIT

echo "== Connecting to the GS65. SSH and sudo may each ask for your server password."
remote_script=$(ssh "${connection[@]}" -- "$MAKERHUB_SERVER" \
  'umask 077; dir=$(mktemp -d /tmp/makerhub-app.XXXXXXXX) && cat > "$dir/app.sh" && printf "%s\n" "$dir/app.sh"' \
  < deploy/app-server.sh)
[[ $remote_script =~ ^/tmp/makerhub-app\.[a-zA-Z0-9]{8}/app\.sh$ ]] || { echo "STOPPED: unexpected upload path." >&2; exit 1; }

forwarding=(-o ExitOnForwardFailure=yes)
if [ "$action" = open ]; then
  forwarding+=(-L "127.0.0.1:$port:127.0.0.1:$port")
fi
ssh -t "${connection[@]}" "${forwarding[@]}" -- "$MAKERHUB_SERVER" \
  "trap 'rm -f \"$remote_script\"; rmdir \"${remote_script%/*}\"' 0; sudo -H bash '$remote_script' '$app' '$action' '$MAKERHUB_TIMEZONE'"
