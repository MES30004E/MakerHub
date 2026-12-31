#!/bin/bash
# Runs on the home server as root. Starts and stops the desktop applications MakerHub asks for.
# MakerHub can only add or remove a file named after an application. What is inside those files is never read.
set -uo pipefail
base=/opt/makerhub/apps
site=SITE
zone=ZONE
exchange=/opt/makerhub-apps/exchange
docker=$(command -v docker || echo /usr/bin/docker)
# MakerHub reads the answers as this account.
reader=4178

say() { printf '%s\n' "$2" > "$base/state/.$1" && chmod 640 "$base/state/.$1" && chgrp $reader "$base/state/.$1" && mv -f "$base/state/.$1" "$base/state/$1"; }
wanted() { [ -e "$base/wanted/$1" ]; }
running() { [ -n "$("$docker" ps -q -f "name=^makerhub-$1\$")" ]; }

settings() {
  case $1 in
    freecad) name=FreeCAD; label=freecad; port=4242
      image=ghcr.io/linuxserver/freecad@sha256:4f7776fa83d08be2d787ca1e9772e707980c93c7426102473f435bda11cffa44 ;;
    bambustudio) name="Bambu Studio"; label=bambu; port=4241
      image=ghcr.io/linuxserver/bambustudio@sha256:249ce317403dae972aa567d92472ab04dae87e057cfbe62c6d8b262e08ba72c1 ;;
  esac
}

# Rules for the window manager; the first that matches a window is used. A window that belongs to another one is a dialog.
# The main window has no title bar, so nothing there can close it, while pop-ups keep theirs with a close button.
# Bambu Studio's file windows open taller than a laptop screen, which hides their buttons, so they get a size that fits.
window_rules() {
  local title
  echo '<?xml version="1.0"?>'
  echo '<openbox_config><applications>'
  echo '<application class="*firefox*"><layer>normal</layer></application>'
  for title in 'Choose one *' 'Choose a directory' 'Save * as:' 'Select * file:' 'Select profile to load:'; do
    echo "<application type=\"dialog\" title=\"$title\"><size><width>960</width><height>520</height></size></application>"
  done
  echo '<application type="normal"><decor>no</decor></application>'
  echo '</applications></openbox_config>'
}
# Puts the shared folder in the list of places in the file windows.
list_shared_folder() {
  "$docker" exec --user 1000:1000 "makerhub-$1" sh -c 'places=/config/.config/gtk-3.0/bookmarks; line="file:///config/shared MakerHub files"; mkdir -p "${places%/*}" && touch "$places" && { grep -qxF "$line" "$places" || echo "$line" >> "$places"; }' >/dev/null 2>&1
}

start() {
  local app=$1 password memory code tries
  settings "$app"
  say "$app" starting
  if ! "$docker" image inspect "$image" >/dev/null 2>&1 && ! "$docker" pull -q "$image" >/dev/null; then say "$app" "failed The download of $name did not finish."; return; fi
  wanted "$app" || return
  password=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  say "$app.password" "$password"
  # The desktop's own account reads its copy.
  (umask 077; printf '%s' "$password" > "$base/$app.secret") && chown 1000:1000 "$base/$app.secret" && chmod 400 "$base/$app.secret"
  memory=$(awk '/^MemTotal/ { print int($2 * 0.6) }' /proc/meminfo)
  "$docker" rm -f "makerhub-$app" >/dev/null 2>&1
  window_rules > "$base/windows.xml" && chmod 644 "$base/windows.xml"
  # The main window always fills the stream, has no way to close or shrink it, and comes back if the application quits.
  if ! "$docker" run -d --name "makerhub-$app" --restart unless-stopped \
    --publish "127.0.0.1:$port:3000/tcp" --shm-size 1g --memory "${memory}k" --pids-limit 2048 \
    --security-opt no-new-privileges=true --log-opt max-size=5m --log-opt max-file=2 \
    --env PUID=1000 --env PGID=1000 --env "TZ=$zone" --env "TITLE=$name" \
    --env HARDEN_DESKTOP=true --env HARDEN_OPENBOX=true \
    --env 'SELKIES_DESKTOP=false|locked' --env 'SELKIES_WM_MAXIMIZE=true|locked' --env SELKIES_WM_BUTTONS=close \
    --env SELKIES_WM_MENUS=false --env SELKIES_WM_KEYBINDS=false --env SELKIES_APP_RESTART=true \
    --env SELKIES_ENABLE_SHARING=false --env SELKIES_UI_SIDEBAR_SHOW_FILES=true \
    --env SELKIES_FILE_TRANSFERS=upload,download --env SELKIES_FILE_MANAGER_PATH=/config/shared \
    --env "SELKIES_ALLOWED_ORIGINS=https://$label.$site" --env "SELKIES_FRAME_ANCESTORS='self',https://$site" \
    --env CUSTOM_USER=makerhub --env SELKIES_BASIC_AUTH_USER=makerhub --env SELKIES_ENABLE_BASIC_AUTH=true \
    --env SELKIES_BASIC_AUTH_PASSWORD_FILE=/run/secrets/stream-password \
    --mount "type=bind,src=$base/$app.secret,dst=/run/secrets/stream-password,readonly" \
    --mount "type=bind,src=$base/windows.xml,dst=/etc/xdg/labwc/rc.xml,readonly" \
    --mount "type=volume,src=makerhub-$app-config,dst=/config" --mount "type=bind,src=$exchange,dst=/config/shared" \
    "$image" >/dev/null; then say "$app" "failed $name could not be started."; return; fi

  tries=0
  while [ $tries -lt 90 ] && wanted "$app"; do
    code=$(printf 'user = "makerhub:%s"\n' "$password" | curl --disable --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 3 -K - "http://127.0.0.1:$port/" 2>/dev/null)
    if [ "$code" = 200 ]; then
      # It must also refuse someone without the password.
      if [ "$(curl --disable --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$port/" 2>/dev/null)" = 401 ]; then share; list_shared_folder "$app"; say "$app" ready; return; fi
      "$docker" rm -f "makerhub-$app" >/dev/null 2>&1
      say "$app" "failed $name answered without a password, so it was stopped."
      return
    fi
    sleep 1; tries=$((tries + 1))
  done
  wanted "$app" || return
  echo "$name last answered $code. Its last messages:"
  "$docker" logs --tail 20 "makerhub-$app" 2>&1 | cut -c1-200
  "$docker" rm -f "makerhub-$app" >/dev/null 2>&1
  say "$app" "failed $name did not answer in time."
}

# Links in Bambu Studio open Firefox in front of it, and a locked window cannot be closed or moved aside.
go_back() {
  [ -e "$base/wanted/$1.return" ] || return 1
  rm -f "$base/wanted/$1.return"
  if running "$1"; then "$docker" exec "makerhub-$1" pkill firefox >/dev/null 2>&1; fi
  return 0
}

# MakerHub reaches the shared folder through its group. A desktop can take the folder back when it starts.
share() { chown 1000:$reader "$exchange" && chmod 2770 "$exchange"; }

settle() {
  local app=$1 state
  state=$(cat "$base/state/$app" 2>/dev/null)
  if wanted "$app"; then
    case $state in failed*) if [ ! "$base/wanted/$app" -nt "$base/state/$app" ]; then return 1; fi ;; ready) if running "$app"; then return 1; fi ;; esac
    start "$app"
  else
    if [ "$state" = stopped ] && ! running "$app"; then return 1; fi
    "$docker" stop -t 10 "makerhub-$app" >/dev/null 2>&1
    "$docker" rm -f "makerhub-$app" >/dev/null 2>&1
    rm -f "$base/$app.secret" "$base/state/$app.password"
    say "$app" stopped
  fi
}

# Someone may change their mind while a desktop starts, so look again until nothing is left to do.
share
for round in 1 2 3 4 5; do
  changed=no
  if go_back bambustudio; then changed=yes; fi
  for app in freecad bambustudio; do if settle "$app"; then changed=yes; fi; done
  if [ $changed = no ]; then break; fi
done
exit 0
