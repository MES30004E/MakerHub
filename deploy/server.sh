#!/bin/bash
# Runs on the home server. deploy/gs65.sh sends it there and starts it: bash server.sh <command> <site>
# MakerHub shares port 443 with the web server container that is already running there.
set -uo pipefail
command=${1:-}
site=${2:-}
stamp=${3:-}
zone=${4:-}
base=/opt/makerhub
store=$base/store
apps=$base/apps
private=/etc/makerhub
upload=$HOME/makerhub-upload
port=4178
# A number with no account behind it owns the records and runs the app.
owner=4178
caddy=loz-caddy
caddyfile=/opt/loz-map/Caddyfile
import='import /data/sites/*.caddy'
ufw=$(command -v ufw || echo /usr/sbin/ufw)
docker=$(command -v docker || echo /usr/bin/docker)
ok=yes

stop() { echo "STOPPED: $*"; ok=no; }
fail() { echo "STOPPED: $*"; sudo -k; exit 1; }
# Swaps the whole file in at once, because a job may read it at any moment.
put() { sudo tee "$1.new" >/dev/null && sudo chmod "$2" "$1.new" && sudo mv -f "$1.new" "$1"; }
dock() { sudo "$docker" "$@"; }
running() { [ -n "$(dock ps -q -f name="^$1\$")" ]; }
current_image() { sudo cat $base/image 2>/dev/null; }
sites_folder() { echo "$(dock volume inspect -f '{{.Mountpoint}}' loz-caddy-data)/sites"; }
is_open() { sudo grep -qxF "$import" $caddyfile 2>/dev/null && sudo test -s "$(sites_folder)/makerhub.caddy"; }
code() { curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$@" 2>/dev/null; }

# True only when the app answers and private records are refused without signing in.
answers() {
  local address
  if [ "$1" = web ]; then set -- --resolve "$site:443:[::1]"; address=https://$site; else set -- -H "Host: $site"; address=http://127.0.0.1:$port; fi
  [ "$(code "$@" "$address/")" = 200 ] && [ "$(code "$@" "$address/api/health")" = 200 ] || return 1
  for path in projects requests settings prints purchases csv/projects; do
    [ "$(code "$@" "$address/api/$path")" = 401 ] || return 1
  done
}
wait_for() {
  local tries=0
  while [ $tries -lt "$1" ]; do
    if answers "$2"; then return 0; fi
    sleep 2; tries=$((tries + 1))
  done
  return 1
}

inspect() {
  sudo -v || fail "sudo did not accept the password"
  case $(sudo "$ufw" status) in "Status: active"*) ;; *) stop "the firewall is not on" ;; esac
  dock info >/dev/null 2>&1 || fail "Docker is not running"
  running $caddy || stop "the web server container ($caddy) is not running"
  sudo test -s $caddyfile || stop "the web server settings are missing"
  if ! running makerhub; then
    if ss -H -tln | awk '{ print $4 }' | grep -q ":$port\$"; then stop "another program is using port $port"; fi
    if getent passwd $owner >/dev/null || getent group $owner >/dev/null; then
      sudo test -d $store || stop "account number $owner is already in use"
    fi
  fi
  if [ "$(df -Pk /opt | awk 'NR == 2 { print $4 }')" -lt 5000000 ]; then stop "less than 5 GB is free"; fi
}

preview() {
  inspect
  echo "== install would add"
  echo "$base (the records, backups and version number) and the Docker container makerhub, reachable only on this computer at port $port"
  echo "a daily backup in $store/backups, keeping the newest 14"
  echo "== open would add"
  echo "$private/duckdns-token, copied from the map's if it is there, and a job that keeps $site pointing here"
  echo "one line in $caddyfile and one settings file, so https://$site shows MakerHub"
  echo "The firewall stays as it is."
  if [ "$ok" = yes ]; then echo "== Ready. Nothing was changed."; else echo "== Not ready. Nothing was changed."; sudo -k; exit 1; fi
}

# Runs a one-off command from an image on the stored records.
admin() {
  local image=$1; shift
  dock run --rm --network none --read-only --tmpfs /tmp --user $owner:$owner --cap-drop ALL --security-opt no-new-privileges \
    -e MAKERHUB_DATA_DIR=/store/data -v $store:/store "$image" node server/admin.mjs "$@"
}
run_app() {
  local runtime=(-e MAKERHUB_TRUST_PROXY=true -e MAKERHUB_BACKUP_DIR=/store/backups -e "TZ=$zone" -v "$store:/store")
  if sudo test -s "$private/google.conf"; then
    runtime+=(-e MAKERHUB_GOOGLE_CONFIG=/run/makerhub/google.conf -v "$private/google.conf:/run/makerhub/google.conf:ro")
  fi
  if sudo test -s "$private/recovery-mail.conf"; then
    runtime+=(-e MAKERHUB_SMTP_CONFIG=/run/makerhub/recovery-mail.conf -v "$private/recovery-mail.conf:/run/makerhub/recovery-mail.conf:ro")
  fi
  if sudo test -d $apps/state; then runtime+=(-e MAKERHUB_APPS_DIR=/apps -v "$apps/wanted:/apps/wanted" -v "$apps/state:/apps/state:ro" -v /opt/makerhub-apps/exchange:/apps/shared); fi
  dock rm -f makerhub >/dev/null 2>&1
  dock run -d --name makerhub --init --restart unless-stopped --network host --read-only --tmpfs /tmp --user $owner:$owner \
    --cap-drop ALL --security-opt no-new-privileges --memory 1g --pids-limit 128 --log-opt max-size=5m --log-opt max-file=2 \
    -e MAKERHUB_DATA_DIR=/store/data -e MAKERHUB_HOST=127.0.0.1 -e MAKERHUB_PORT=$port -e MAKERHUB_ORIGIN="https://$site" \
    "${runtime[@]}" "$1" >/dev/null
}

backup_job() {
  put /usr/local/sbin/makerhub-backup 755 <<Y
#!/bin/sh
# Backs up MakerHub and keeps the newest 14 daily copies.
set -eu
$docker exec makerhub node server/admin.mjs backup /store/backups/daily-\$(date +%Y%m%d-%H%M%S)
ls -1d $store/backups/daily-* | sort -r | tail -n +15 | while read -r old; do rm -rf "\$old"; done
Y
  put /etc/systemd/system/makerhub-backup.service 644 <<'Y'
[Unit]
Description=Back up MakerHub

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/makerhub-backup
Y
  put /etc/systemd/system/makerhub-backup.timer 644 <<'Y'
[Unit]
Description=Back up MakerHub every night

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true

[Install]
WantedBy=timers.target
Y
  sudo systemctl daemon-reload && sudo systemctl enable --now --quiet makerhub-backup.timer
}

# The job that starts and stops FreeCAD and Bambu Studio. MakerHub asks for one by leaving a file, so it never controls Docker itself.
applications() {
  [ -f "$upload/apps.sh" ] || return 1
  if ! sudo test -d $apps/state && { running makerhub-freecad || running makerhub-bambustudio; }; then
    echo "Save your work and stop the FreeCAD or Bambu Studio session that is open in Terminal, then run install again."
    return 1
  fi
  sudo mkdir -p $apps/wanted $apps/state /opt/makerhub-apps/exchange || return 1
  sudo chmod 700 /opt/makerhub-apps && sudo chown 1000:$owner /opt/makerhub-apps/exchange && sudo chmod 2770 /opt/makerhub-apps/exchange || return 1
  sudo chmod 700 $apps && sudo chown $owner:$owner $apps/wanted && sudo chmod 700 $apps/wanted || return 1
  sudo chown 0:$owner $apps/state && sudo chmod 750 $apps/state || return 1
  sed -e "s/^site=SITE\$/site=$site/" -e "s|^zone=ZONE\$|zone=$zone|" "$upload/apps.sh" | put /usr/local/sbin/makerhub-apps 755 || return 1
  put /etc/systemd/system/makerhub-apps.service 644 <<'Y'
[Unit]
Description=Start and stop the desktop applications MakerHub asks for
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/makerhub-apps
LogLevelMax=notice
SyslogLevel=notice
Y
  put /etc/systemd/system/makerhub-apps.path 644 <<Y
[Unit]
Description=Notice when MakerHub asks for a desktop application

[Path]
PathChanged=$apps/wanted

[Install]
WantedBy=multi-user.target
Y
  # A request made while the job is finishing could be missed, so it also looks every minute.
  put /etc/systemd/system/makerhub-apps.timer 644 <<'Y'
[Unit]
Description=Check the desktop applications MakerHub asks for

[Timer]
OnBootSec=1min
OnUnitInactiveSec=1min

[Install]
WantedBy=timers.target
Y
  sudo systemctl daemon-reload && sudo systemctl enable --now --quiet makerhub-apps.path makerhub-apps.timer && sudo systemctl start --no-block makerhub-apps.service
}
streams_answer() { local label; for label in freecad bambu; do [ "$(code --resolve "$label.$site:443:[::1]" "https://$label.$site/")" = 401 ] || return 1; done; }

# Gives each application its own address on a site that is already online. A problem puts the earlier settings back.
publish_applications() {
  local file before image others_before tries=0
  file=$(sites_folder)/makerhub.caddy
  if [ "$(sudo cat "$file")" = "$(site_settings)" ]; then streams_answer && return 0; fi
  before=$(sudo cat "$file")
  others_before=$(others)
  image=$(dock inspect -f '{{.Config.Image}}' $caddy)
  site_settings | put "$file" 644
  if valid_settings "$image" "$(sites_folder)"; then
    dock restart $caddy >/dev/null
    echo "== Getting certificates for the applications (up to 2 minutes)"
    while [ $tries -lt 60 ]; do
      if streams_answer && answers web && [ "$(others)" = "$others_before" ]; then return 0; fi
      sleep 2; tries=$((tries + 1))
    done
    dock logs --tail 15 $caddy 2>&1 | grep -i error | cut -c1-300
  fi
  printf '%s\n' "$before" | put "$file" 644
  dock restart $caddy >/dev/null
  wait_for 30 web || echo "WARNING: check https://$site; it did not answer after the earlier settings were put back."
  return 1
}

install_app() {
  inspect
  [ -f "$upload/source.tar.gz" ] || stop "the upload is missing"
  case $stamp in ''|*[!0-9]*) stop "the version number is missing" ;; esac
  case $zone in ''|*[!A-Za-z0-9_/+-]*) stop "the time zone is missing" ;; esac
  [ "$ok" = yes ] || fail "nothing was changed"
  local image=makerhub:$stamp before backup source
  before=$(current_image)
  source=$(mktemp -d)
  tar -C "$source" -xzf "$upload/source.tar.gz" && chmod -R u=rwX,go=rX "$source" || fail "the upload is damaged; nothing was changed"
  echo "== Building MakerHub. The first time takes a few minutes."
  dock build -q -t "$image" "$source" >/dev/null || { rm -rf "$source"; fail "the build failed; nothing was changed"; }
  rm -rf "$source"
  sudo mkdir -p $base && sudo chmod 755 $base
  if ! sudo test -d $store; then sudo mkdir -p $store/backups; sudo chown -R $owner:$owner $store; sudo chmod -R go= $store; fi

  if sudo test -s $store/data/makerhub.sqlite; then
    # The old version stops first, so the backup holds everything recorded so far.
    dock stop makerhub >/dev/null 2>&1
    backup=/store/backups/before-$stamp
    if ! admin "${before:-$image}" backup $backup; then
      [ -n "$before" ] && run_app "$before"
      fail "the backup failed, so the earlier version was started again"
    fi
  else
    before=
    echo "== Creating your account. Save this password in your password manager now; it is not shown again."
    admin "$image" account owner owner || fail "the account was not created"
  fi

  local ready=yes
  applications || ready=no
  if run_app "$image" && wait_for 30 local; then
    echo "$image" | put $base/image 644
    dock images makerhub --format '{{.Repository}}:{{.Tag}}' | grep -vxF -e "$image" -e "${before:-$image}" | while read -r old; do dock rmi "$old" >/dev/null 2>&1; done
    backup_job || echo "WARNING: the daily backup was not set up. Run install again."
    echo "== MakerHub $stamp is running."
    if [ $ready = yes ] && is_open; then publish_applications || ready=no; fi
    if [ $ready = yes ]; then echo "== FreeCAD and Bambu Studio can be opened from Applications."; else echo "WARNING: MakerHub works, but its applications were not set up. The reason is above."; fi
    if is_open; then echo "== It is online at https://$site"; else echo "== The internet cannot see it yet. Next: open"; fi
    return
  fi
  dock logs --tail 10 makerhub 2>&1 | cut -c1-300
  dock rm -f makerhub >/dev/null 2>&1
  if [ -n "$before" ]; then
    # Records may already be in the new version's format, so the old version gets the backup.
    sudo mv $store/data "$store/data-failed-$stamp"
    if admin "$before" restore $backup /store/data && run_app "$before" && wait_for 30 local; then
      fail "the new version did not start, so the earlier version and its records were put back"
    fi
    fail "neither version started. Your records are safe in $store/backups/before-$stamp"
  fi
  fail "MakerHub did not start. Run install again after fixing the problem above; the password shown stays valid"
}

updater() { cat <<'Y'
#!/bin/sh
# Sends this server's public IPv6 address to DuckDNS when it changes, and daily.
set -eu
state=/var/lib/makerhub/address
address=$(ip -6 -o addr show scope global | awk '$4 ~ /^[23]/ && !/temporary/ && !/deprecated/ { sub(/\/.*/, "", $4); print $4; exit }')
[ -n "$address" ] || { echo "No public IPv6 address"; exit 1; }
if [ "$(cat "$state" 2>/dev/null)" = "$address" ] && [ -n "$(find "$state" -mtime -1)" ]; then exit 0; fi
token=$(cat /etc/makerhub/duckdns-token)
# The URL goes in through standard input so the token never shows in the process list.
send() { printf 'url = "https://www.duckdns.org/update?domains=NAME&token=%s&%s"\n' "$token" "$1" | curl -sS --max-time 20 -K -; }
# DuckDNS adds an IPv4 address by itself; it cannot reach this server.
[ -e "$state" ] || [ "$(send clear=true)" = OK ] || { echo "DuckDNS refused the token or name"; exit 1; }
[ "$(send "ipv6=$address")" = OK ] || { echo "DuckDNS refused the update"; exit 1; }
echo "$address" > "$state"
Y
}

address() {
  local token
  sudo mkdir -p $private /var/lib/makerhub && sudo chmod 700 $private
  if ! sudo test -s $private/duckdns-token; then
    if sudo test -s /etc/loz-map/duckdns-token; then
      sudo sh -c "umask 077; cat /etc/loz-map/duckdns-token > $private/duckdns-token"
    else
      printf 'Paste the DuckDNS token (it stays hidden), then press Return: '
      read -rs token; echo
      printf '%s\n' "$token" | grep -Eq '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' || { echo "That does not look like a DuckDNS token."; return 1; }
      printf '%s\n' "$token" | sudo sh -c "umask 077; cat > $private/duckdns-token"
    fi
  fi
  updater | sed "s/NAME/${site%.duckdns.org}/" | put /usr/local/sbin/makerhub-duckdns 755
  put /etc/systemd/system/makerhub-duckdns.service 644 <<'Y'
[Unit]
Description=Update the MakerHub DuckDNS address
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/makerhub-duckdns
StateDirectory=makerhub
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
Y
  put /etc/systemd/system/makerhub-duckdns.timer 644 <<'Y'
[Unit]
Description=Check the MakerHub DuckDNS address every 5 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
Y
  sudo systemctl daemon-reload
  # Runs once through systemd, so a problem with its restrictions shows now.
  if sudo systemctl start makerhub-duckdns.service && sudo systemctl enable --now --quiet makerhub-duckdns.timer; then return 0; fi
  sudo journalctl -q --no-pager -n 5 -u makerhub-duckdns.service
  sudo rm -f $private/duckdns-token
  return 1
}

# Application addresses keep no visit log, because a link that opens one works like a key.
site_settings() {
  local label
  main_settings
  if sudo test -d $apps/state; then for label in freecad bambu; do cat <<Y
https://$label.$site {
	tls {
		issuer acme {
			disable_http_challenge
		}
	}
	header X-Robots-Tag "noindex, nofollow"
	header -Server
	reverse_proxy 127.0.0.1:$port
}
Y
  done; fi
}
main_settings() { cat <<Y
https://$site {
	tls {
		issuer acme {
			disable_http_challenge
		}
	}
	header X-Robots-Tag "noindex, nofollow"
	header -Server
	encode /assets/* zstd gzip
	log_skip /api/google/callback
	log {
		output stdout
		format filter {
			request>headers>X-Guest-Key delete
			request>headers>Cookie delete
		}
	}
	reverse_proxy 127.0.0.1:$port
}
Y
}

# Keeps every other line of the shared settings exactly as it was.
import_line() {
  local file=$1 text
  text=$(sudo cat "$file" && echo .) || return 1
  text=${text%.}
  text=$(printf '%s' "$text" | grep -vxF "$import"; echo .)
  text=${text%.}
  [ "$2" = add ] && text=$text$import$'\n'
  # Written in place: the container holds on to this exact file.
  printf '%s' "$text" | sudo tee "$file" >/dev/null
}
each_settings_file() { for file in $caddyfile $caddyfile.page; do if sudo test -s $file; then import_line $file "$1" || return 1; fi; done; }
others() { sudo grep -oE '^https://[^ {]+' $caddyfile | while read -r address; do echo "$address $(code --resolve "${address#https://}:443:[::1]" "$address/")"; done; }

valid_settings() {
  dock run --rm --network none --tmpfs /config --tmpfs /data -v "$2:/data/sites:ro" -v $caddyfile:/base:ro "$1" \
    sh -c "{ cat /base; echo; grep -qxF '$import' /base || echo '$import'; } > /config/Caddyfile && caddy validate --adapter caddyfile --config /config/Caddyfile" >/dev/null 2>&1
}

withdraw() {
  each_settings_file drop
  sudo rm -f "$(sites_folder)/makerhub.caddy"
  dock restart $caddy >/dev/null
}

open_site() {
  local image folder before
  inspect
  running makerhub || stop "run install first"
  if [ "$ok" = yes ] && ! answers local; then stop "MakerHub is not answering, or shows records without signing in"; fi
  [ "$ok" = yes ] || fail "nothing was changed"
  before=$(others)
  address || fail "the address was not set. Nothing is online"
  image=$(dock inspect -f '{{.Config.Image}}' $caddy)
  folder=$(sites_folder)
  sudo mkdir -p "$folder"
  site_settings | put "$folder/makerhub.caddy" 644
  if ! valid_settings "$image" "$folder"; then
    sudo rm -f "$folder/makerhub.caddy"
    fail "the web server rejected the new settings, so they were not used"
  fi
  each_settings_file add
  dock restart $caddy >/dev/null
  echo "== Getting the certificate (up to 2 minutes)"
  if ! wait_for 60 web; then
    dock logs --tail 15 $caddy 2>&1 | grep -i error | cut -c1-300
    withdraw
    fail "MakerHub did not come up at its address, so it was taken offline again"
  fi
  if [ "$(others)" != "$before" ]; then
    withdraw
    fail "another site on this server changed its answer, so MakerHub was taken offline again"
  fi
  echo "== Online: https://$site"
}

close_site() {
  sudo -v || exit 1
  if is_open || sudo grep -qxF "$import" $caddyfile; then withdraw; fi
  echo "== Offline. MakerHub and its records stay on this computer."
}

password() {
  sudo -v || exit 1
  running makerhub || fail "MakerHub is not running"
  dock exec makerhub node server/admin.mjs password owner && echo "== Every device must sign in again with this password. The username is owner. Set up your sign-in methods again in Settings."
}

google_config() {
  local id secret temporary
  sudo -v || exit 1
  if is_open && ! sudo grep -qF 'log_skip /api/google/callback' "$(sites_folder)/makerhub.caddy"; then
    fail "run open with the updated script first so Google returns stay out of the access log"
  fi
  echo "Register this redirect URI in Google Cloud: https://$site/api/google/callback"
  IFS= read -r -p 'Google client ID: ' id || fail "the client ID was not entered"
  [[ "$id" =~ ^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$ && ${#id} -le 240 ]] || fail "the Google client ID has the wrong format"
  IFS= read -rs -p 'Google client secret: ' secret || fail "the client secret was not entered"
  echo
  [[ "$secret" =~ ^[a-zA-Z0-9_-]{8,240}$ ]] || fail "the Google client secret has the wrong format"
  sudo install -d -m 700 "$private" || fail "the settings folder could not be created"
  temporary=$(sudo mktemp "$private/google.XXXXXXXX") || fail "the settings file could not be created"
  if ! { printf '%s\n' "$id" "$secret" | sudo tee "$temporary" >/dev/null &&
         sudo chown "0:$owner" "$temporary" && sudo chmod 640 "$temporary" && sudo mv -f "$temporary" "$private/google.conf"; }; then
    sudo rm -f "$temporary"
    fail "the Google settings could not be saved"
  fi
  echo "== Google settings saved. Run install to use them."
}

mail_config() {
  local host port user password from temporary
  sudo -v || exit 1
  IFS= read -r -p 'SMTP server [smtp.gmail.com]: ' host || fail "the SMTP server was not entered"
  IFS= read -r -p 'SMTP port [465]: ' port || fail "the SMTP port was not entered"
  IFS= read -r -p 'SMTP username or Gmail address: ' user || fail "the SMTP username was not entered"
  IFS= read -rs -p 'SMTP password or Gmail app password: ' password || fail "the SMTP password was not entered"
  echo
  IFS= read -r -p 'From email address [same as username]: ' from || fail "the sender was not entered"
  host=${host:-smtp.gmail.com}
  port=${port:-465}
  from=${from:-$user}
  [[ $host =~ ^[A-Za-z0-9.-]{1,253}$ && $port =~ ^(465|587)$ ]] || fail "use a valid SMTP hostname and port 465 or 587"
  [[ -n $user && ${#user} -le 254 && -n $password && ${#password} -le 512 && $from =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ && ${#from} -le 254 && "$user$password" != *$'\r'* ]] || fail "check the SMTP username, password and sender address"
  sudo install -d -m 700 "$private" || fail "the settings folder could not be created"
  temporary=$(sudo mktemp "$private/recovery-mail.XXXXXXXX") || fail "the settings file could not be created"
  if ! { printf '%s\n' "$host" "$port" "$user" "$password" "$from" | sudo tee "$temporary" >/dev/null &&
         sudo chown "0:$owner" "$temporary" && sudo chmod 640 "$temporary" && sudo mv -f "$temporary" "$private/recovery-mail.conf"; }; then
    sudo rm -f "$temporary"
    fail "the SMTP settings could not be saved"
  fi
  echo "== SMTP settings saved. Run install to enable recovery email."
}

status() {
  sudo -v || exit 1
  echo "== MakerHub"; dock ps -a -f name='^makerhub$' --format '{{.Image}} {{.Status}}'
  if answers local; then echo "answers, and refuses records without signing in: yes"; else echo "answers, and refuses records without signing in: NO"; fi
  echo "== Web address"
  if ! is_open; then echo "offline (run open; the map's own open command also switches it off)"
  elif answers web; then echo "online with a trusted certificate: https://$site"
  else echo "NOT WORKING; run close"; fi
  echo "points at: $(sudo cat /var/lib/makerhub/address 2>/dev/null || echo 'not set')"
  if sudo test -d $apps/state; then
    echo "== Applications"
    for app in freecad bambustudio; do
      echo "$app: $(sudo test -e $apps/wanted/$app && echo 'asked for' || echo 'not asked for'), $(sudo cat $apps/state/$app 2>/dev/null || echo stopped)"
      dock ps -a -f name="^makerhub-$app\$" --format '  container: {{.Status}}'
      dock logs --tail 12 makerhub-$app 2>&1 | grep -v 'No such container' | cut -c1-200 | sed 's/^/  /'
    done
    echo "the job that starts them: $(systemctl is-active makerhub-apps.path), last messages:"
    sudo journalctl -q --no-pager -n 8 -o cat -u makerhub-apps.service | cut -c1-200 | sed 's/^/  /'
  fi
  echo "== Newest backups"; sudo ls -1 $store/backups 2>/dev/null | sort | tail -3
  echo "== Problems reported"; dock logs --tail 200 makerhub 2>&1 | grep -v 'listening at' | tail -5 | cut -c1-200
}

# Prints the time and name of the newest finished backup.
# Only a finished backup has a manifest, and the time inside it is the one clock all backups share.
newest_backup() {
  sudo find $store/backups -mindepth 2 -maxdepth 2 -name manifest.json -exec grep -H -m1 '"createdAt"' {} + 2>/dev/null |
    sed -nE 's#^.*/backups/((daily|before)-[0-9-]+)/manifest\.json:.*"createdAt": "([0-9TZ:.-]+)".*$#\3 \1#p' | sort | tail -n 1
}

# Leaves one readable copy of the newest finished backup for the Mac to collect. The Mac removes it afterwards.
fetch() {
  local newest
  sudo -v || exit 1
  newest=$(newest_backup)
  [ -n "$newest" ] || fail "there is no finished backup on the server yet"
  if ! (umask 077; rm -f "$upload/backup.tar"; sudo tar -C $store/backups -cf - "${newest#* }" > "$upload/backup.tar"); then
    rm -f "$upload/backup.tar"
    fail "the backup could not be read"
  fi
}

clear_rehearsal() {
  dock rm -f makerhub-rehearsal >/dev/null 2>&1
  sudo find $base -mindepth 1 -maxdepth 1 -type d -name 'rehearsal.*' -exec rm -rf {} +
}
# Runs inside the practice MakerHub: waits for it, checks that it guards its records, and counts them.
rehearsal_check() { cat <<'Y'
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const answer = path => fetch('http://127.0.0.1:4178' + path).then(reply => reply.status,() => 0);
for (let tries = 0;await answer('/api/health') !== 200;tries++) {
  if (tries >= 60) process.exit(1);
  await new Promise(done => setTimeout(done,500));
}
if (await answer('/api/projects') !== 401) process.exit(1);
const workshops = '/rehearsal/data/workshops';
const roots = ['/rehearsal/data/',...(existsSync(workshops) ? readdirSync(workshops).map(id => workshops + '/' + id + '/') : [])];
const count = table => roots.reduce((sum,root) => {
  const db = new DatabaseSync(root + 'makerhub.sqlite',{ readOnly:true });
  try { return sum + db.prepare('SELECT count(*) AS total FROM ' + table).get().total; } finally { db.close(); }
},0);
const [projects,requests,stock,files] = [['projects','project'],['requests','print request'],['inventory','stock item'],['files','attached file']]
  .map(([table,name]) => { const total = count(table);return total + ' ' + name + (total === 1 ? '' : 's'); });
const { createdAt } = JSON.parse(readFileSync('/rehearsal/data/restored-from.json','utf8'));
console.log('Backup made ' + new Date(createdAt).toLocaleString('en-GB',{ dateStyle:'long',timeStyle:'short' }) + '. It holds ' + projects + ', ' + requests + ', ' + stock + ' and ' + files + '.');
Y
}

# Restores the newest backup into a temporary folder and starts a second MakerHub from it.
# Neither container has a network, a port or the live records, so nothing can reach it and it can change nothing.
rehearse() {
  local newest image room safe
  sudo -v || exit 1
  image=$(current_image)
  [ -n "$image" ] || fail "MakerHub is not installed"
  newest=$(newest_backup)
  [ -n "$newest" ] || fail "there is no finished backup on the server yet"
  clear_rehearsal
  # Clears up after an interruption too. A failure clears up first, while sudo is still open.
  trap clear_rehearsal EXIT
  give_up() { clear_rehearsal; trap - EXIT; fail "$1. Your live records were not touched"; }
  room=$(sudo mktemp -d $base/rehearsal.XXXXXXXX) || give_up "the temporary folder could not be made"
  sudo chown $owner:$owner "$room" && sudo chmod 700 "$room" || give_up "the temporary folder could not be prepared"
  safe=(--network none --read-only --tmpfs /tmp --user $owner:$owner --cap-drop ALL --security-opt no-new-privileges --memory 1g --pids-limit 128)
  echo "== Restoring ${newest#* } into a temporary folder"
  dock run --rm "${safe[@]}" -v "$store/backups/${newest#* }:/backup:ro" -v "$room:/rehearsal" "$image" \
    node server/admin.mjs restore /backup /rehearsal/data || give_up "the backup could not be restored"
  echo "== Starting a separate MakerHub from it"
  dock run -d --name makerhub-rehearsal --init "${safe[@]}" -e MAKERHUB_DATA_DIR=/rehearsal/data -e MAKERHUB_HOST=127.0.0.1 -e MAKERHUB_PORT=4178 -e "TZ=$zone" \
    -v "$room:/rehearsal" "$image" >/dev/null
  if ! rehearsal_check | dock exec -i makerhub-rehearsal node --input-type=module -; then
    dock logs --tail 10 makerhub-rehearsal 2>&1 | cut -c1-300
    give_up "MakerHub did not start from the restored backup"
  fi
  clear_rehearsal
  trap - EXIT
  echo "== Practice restore passed. The temporary copy was removed."
  if answers local; then echo "Your live MakerHub is running as before."; else echo "WARNING: your live MakerHub is not answering. Run status."; fi
}

remove() {
  close_site
  dock rm -f makerhub makerhub-freecad makerhub-bambustudio >/dev/null 2>&1
  clear_rehearsal
  sudo systemctl disable --now --quiet makerhub-duckdns.timer makerhub-backup.timer makerhub-apps.path makerhub-apps.timer 2>/dev/null
  sudo rm -rf $apps
  sudo rm -f /etc/systemd/system/makerhub-apps.service /etc/systemd/system/makerhub-apps.path /etc/systemd/system/makerhub-apps.timer /usr/local/sbin/makerhub-apps
  sudo rm -f /etc/systemd/system/makerhub-duckdns.service /etc/systemd/system/makerhub-duckdns.timer /etc/systemd/system/makerhub-backup.service \
    /etc/systemd/system/makerhub-backup.timer /usr/local/sbin/makerhub-duckdns /usr/local/sbin/makerhub-backup $private/duckdns-token "$private/google.conf" "$private/recovery-mail.conf" /var/lib/makerhub/address
  sudo rmdir $private /var/lib/makerhub 2>/dev/null
  sudo systemctl daemon-reload
  echo "== Removed. Your records and backups were kept in $store. FreeCAD and Bambu Studio files were kept in /opt/makerhub-apps and their Docker volumes"
}

case $site in *[!a-z0-9.-]*|'') echo "STOPPED: the web address is missing"; exit 1 ;; *.duckdns.org) ;; *) echo "STOPPED: use a duckdns.org address"; exit 1 ;; esac
case $command in
  preview) preview ;; install) install_app ;; open) open_site ;; close) close_site ;; password) password ;; google) google_config ;; mail) mail_config ;; status) status ;; fetch) fetch ;; rehearse) rehearse ;; remove) remove ;;
  *) echo "Commands: preview, install, open, close, password, google, mail, status, fetch, rehearse, remove"; exit 1 ;;
esac
result=$?
sudo -k
exit $result
