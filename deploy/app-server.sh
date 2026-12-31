#!/bin/bash
# Invoked on the GS65 by gs65-apps.sh. Keep the desktops off the public proxy.
set -euo pipefail

fail() {
  printf 'STOPPED: %s\n' "$1" >&2
  exit 1
}

app=${1:-}
action=${2:-}
zone=${3:-}
case $app in
  bambustudio)
    title="Bambu Studio"
    port=4241
    image=ghcr.io/linuxserver/bambustudio@sha256:249ce317403dae972aa567d92472ab04dae87e057cfbe62c6d8b262e08ba72c1
    ;;
  freecad)
    title=FreeCAD
    port=4242
    image=ghcr.io/linuxserver/freecad@sha256:4f7776fa83d08be2d787ca1e9772e707980c93c7426102473f435bda11cffa44
    ;;
  *) fail "Choose bambustudio or freecad." ;;
esac

case $action in
  port) printf '%s\n' "$port"; exit 0 ;;
  open|status|stop) ;;
  *) fail "Choose open, status or stop." ;;
esac
[ "$(id -u)" = 0 ] || fail "The GS65 launcher requires sudo."
command -v docker >/dev/null || fail "Docker is required."

name="makerhub-$app"
label="org.makerhub.workshop-app=$app"
active=$(docker ps --filter "name=^/$name$" --filter "label=$label" --format '{{.ID}}')
case $action in
  status)
    if [ -n "$active" ]; then printf '%s is running.\n' "$title"; else printf '%s is stopped.\n' "$title"; fi
    exit 0
    ;;
  stop)
    if [ -n "$active" ]; then docker stop --time 8 "$active" >/dev/null; fi
    printf '%s is stopped.\n' "$title"
    exit 0
    ;;
esac

[ -z "$active" ] || fail "$title is already running. Return to its terminal or run stop first."
[[ $zone =~ ^[A-Za-z0-9_+/-]+$ ]] || fail "The server time zone is missing or invalid."
version=$(docker version --format '{{.Server.Version}}')
major=${version%%.*}
[[ $major =~ ^[0-9]+$ ]] && [ "$major" -ge 28 ] || fail "Docker Engine 28 or later is required for private loopback ports."
platform=$(docker info --format '{{.OSType}}/{{.Architecture}}')
case "$app:$platform" in
  *:linux/x86_64|*:linux/amd64|freecad:linux/aarch64|freecad:linux/arm64) ;;
  *) fail "$title is unavailable for $platform." ;;
esac
command -v curl >/dev/null || fail "curl is required."

umask 077
install -d -m 0700 /etc/makerhub-apps /opt/makerhub-apps
secret="/etc/makerhub-apps/$app.password"
if [ ! -s "$secret" ]; then
  printf 'Set a separate browser password for %s (16–72 printable ASCII characters, without spaces).\n' "$title"
  IFS= read -rs -p 'Browser password: ' password || fail "No browser password was entered."
  printf '\n'
  pattern='^[!-~]{16,72}$'
  export LC_ALL=C
  [[ $password =~ $pattern ]] || fail "The browser password does not meet the length or character requirements."
  (set -o noclobber; printf '%s\n' "$password" > "$secret") || fail "The password file already exists."
  unset password
fi

exchange=/opt/makerhub-apps/exchange
install -d -m 0770 "$exchange"
chown 1000:1000 "$exchange"
binding="127.0.0.1:$port"
session_id=
cleanup() {
  if [ -n "$session_id" ] && docker container inspect "$session_id" >/dev/null 2>&1; then
    if docker stop --time 8 "$session_id" >/dev/null; then
      printf '%s stopped.\n' "$title"
    else
      printf 'Could not stop %s. Run the launcher with stop to retry.\n' "$title" >&2
      return 1
    fi
  fi
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'Starting %s. The first start may download the desktop image.\n' "$title"
session_id=$(docker run --detach --rm --name "$name" --label "$label" \
  --network bridge --publish "$binding:3001/tcp" --shm-size 1g \
  --security-opt no-new-privileges=true \
  --env PUID=1000 --env PGID=1000 --env "TZ=$zone" \
  --env HARDEN_DESKTOP=true --env SELKIES_ENABLE_SHARING=false \
  --env SELKIES_UI_SIDEBAR_SHOW_FILES=true --env SELKIES_FILE_TRANSFERS=upload,download \
  --env SELKIES_FILE_MANAGER_PATH=/config/shared --env "SELKIES_ALLOWED_ORIGINS=https://$binding" \
  --env CUSTOM_USER=makerhub --env FILE__PASSWORD=/run/secrets/stream-password \
  --mount "type=bind,src=$secret,dst=/run/secrets/stream-password,readonly" \
  --mount "type=volume,src=$name-config,dst=/config" \
  --mount "type=bind,src=$exchange,dst=/config/shared" \
  "$image")
[ "$(docker port "$session_id" 3001/tcp)" = "$binding" ] || fail "Docker did not publish the expected private port."

url="https://$binding/"
response=
for ((attempt = 0; attempt < 30; attempt++)); do
  # The container creates a self-signed TLS certificate. This probe sends no credentials.
  response=$(curl --noproxy '*' --insecure --silent --max-time 2 --output /dev/null --write-out '%{http_code}' "$url") || response=000
  case $response in
    401) break ;;
    000|502|503) sleep 1 ;;
    *) fail "The desktop answered with HTTP $response instead of requiring a password." ;;
  esac
done
[ "$response" = 401 ] || fail "The desktop did not answer in time. Run open to retry."

printf '%s is ready at %s\n' "$title" "$url"
printf 'Sign in as makerhub with the browser password. Press Enter here to stop the desktop.\n'
IFS= read -r || true
