#!/usr/bin/env bash
# One-time SYSTEM setup, performed by the administrator, NOT by codex via sudo.
# Does not clone/copy the app, create current, or start room-configurator.service.
# Usage: bash /root/prepare-system-root.sh escapade.norrmobler.com
# Before running: DNS A must point ONLY to 147.45.165.151, no unrelated AAAA;
# inbound TCP 80/443 must be allowed in Timeweb/network firewall.
# Read this file before executing. Never run it with bash -x (contains key input).
set -euo pipefail
umask 077

readonly EXPECTED_IP='147.45.165.151'
readonly APP='/opt/room-configurator'
readonly UNIT='room-configurator.service'
readonly MARKER='room-configurator-managed'
DOMAIN="${1:-escapade.norrmobler.com}"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die 'Run this once as root, not through the future codex sudo rules.'
[[ $# -le 1 ]] || die 'Usage: bash prepare-system-root.sh [domain]'
[[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die 'Invalid DNS hostname.'
ip -4 -o addr show scope global | awk '{split($4,a,"/");print a[1]}' | grep -Fxq "$EXPECTED_IP" || die 'Wrong server: expected 147.45.165.151. No changes made.'
[[ -d "$APP" && ! -L "$APP" ]] || die 'Application directory must exist and must not be a symlink.'
[[ ! -e "$APP/current" && ! -L "$APP/current" ]] || die 'An application release already exists; review manually instead of rerunning initial setup.'
[[ "$(stat -c %U "$APP")" == codex ]] || die 'Application directory must belong to codex.'
[[ "$(id -u codex)" != 0 ]] || die 'Invalid codex account.'
runuser -u codex -- test -w "$APP" || die 'codex cannot write to the application directory.'
! systemctl is-active --quiet "$UNIT" || die 'Application is already running; review manually instead of rerunning setup.'

# Refuse to overwrite files belonging to another application/administrator.
for path in /etc/systemd/system/room-configurator.service /etc/sudoers.d/room-configurator /etc/nginx/sites-available/room-configurator.conf /etc/room-configurator.env /etc/letsencrypt/renewal-hooks/deploy/room-configurator; do
  [[ ! -L "$path" ]] || die "Unexpected symlink: $path"
  if [[ -e "$path" ]]; then
    grep -Fq "$MARKER" "$path" || die "Existing unmanaged file: $path"
  fi
done
if [[ -e /etc/nginx/sites-enabled/room-configurator.conf || -L /etc/nginx/sites-enabled/room-configurator.conf ]]; then
  [[ "$(readlink /etc/nginx/sites-enabled/room-configurator.conf)" == /etc/nginx/sites-available/room-configurator.conf ]] || die 'Existing unrelated enabled site.'
fi

resolved="$(getent ahostsv4 "$DOMAIN" | awk '{print $1}' | sort -u)" || die 'DNS A lookup failed. Configure DNS first.'
[[ "$resolved" == "$EXPECTED_IP" ]] || die 'DNS A must point only to 147.45.165.151 before issuing HTTPS.'
printf 'Configure only %s on %s; no application deployment.\n' "$DOMAIN" "$EXPECTED_IP"
read -r -p "Email for Let's Encrypt certificate notices: " CERT_EMAIL
[[ "$CERT_EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ && "$CERT_EMAIL" != -* ]] || die 'Invalid email.'

# Use Ubuntu's signed packages. No third-party shell installer or full upgrade.
apt-get update
apt-get install -y --no-install-recommends nodejs nginx certbot ca-certificates
[[ "$(/usr/bin/node -p 'Number(process.versions.node.split(".")[0])')" -ge 22 ]] || die 'Node.js 22+ is required.'

stage="$(mktemp -d /root/room-configurator-setup.XXXXXX)"
trap 'rm -rf -- "$stage"' EXIT

# systemd reads this root-only file before dropping privileges to codex.
# Keep credentials outside releases and Git. An existing managed file is kept.
if [[ ! -e /etc/room-configurator.env ]]; then
  read -r -s -p 'Server API key (input hidden): ' API_KEY
  printf '\n'
  [[ "$API_KEY" =~ ^[A-Za-z0-9_-]+$ ]] || die 'API key is empty or contains unsupported characters.'
  read -r -p 'Image model [gpt-image-2.5-sunburst]: ' IMAGE_MODEL
  IMAGE_MODEL="${IMAGE_MODEL:-gpt-image-2.5-sunburst}"
  [[ "$IMAGE_MODEL" =~ ^[A-Za-z0-9._-]+$ ]] || die 'Invalid model identifier.'
  {
    printf '# %s\nNODE_ENV=production\nPORT=4173\n' "$MARKER"
    printf 'OPENAI_API_KEY=%s\nOPENAI_IMAGE_MODEL=%s\n' "$API_KEY" "$IMAGE_MODEL"
  } > "$stage/app.env"
  install -o root -g root -m 0600 "$stage/app.env" /etc/room-configurator.env
  unset API_KEY IMAGE_MODEL
fi
chown root:root /etc/room-configurator.env
chmod 0600 /etc/room-configurator.env

cat > "$stage/app.service" <<'UNIT_FILE'
# room-configurator-managed
[Unit]
Description=Escapade furniture configurator
Wants=network-online.target
After=network-online.target
ConditionPathExists=/opt/room-configurator/current/server.mjs
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=exec
User=codex
Group=codex
WorkingDirectory=/opt/room-configurator/current
EnvironmentFile=/etc/room-configurator.env
ExecStart=/usr/bin/node /opt/room-configurator/current/server.mjs
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
CapabilityBoundingSet=
AmbientCapabilities=
StandardOutput=journal
StandardError=journal
SyslogIdentifier=room-configurator

[Install]
WantedBy=multi-user.target
UNIT_FILE
install -o root -g root -m 0644 "$stage/app.service" /etc/systemd/system/room-configurator.service

# Exact command + exact arguments; no wildcards, shell, edit, daemon-reload,
# nginx management, package management, or access to other units/journals.
cat > "$stage/sudoers" <<'SUDOERS'
# room-configurator-managed
Cmnd_Alias ROOM_CONFIGURATOR_CONTROL = /usr/bin/systemctl start room-configurator.service, \
    /usr/bin/systemctl stop room-configurator.service, \
    /usr/bin/systemctl restart room-configurator.service, \
    /usr/bin/systemctl is-active room-configurator.service, \
    /usr/bin/systemctl --no-pager --full status room-configurator.service, \
    /usr/bin/journalctl --no-pager --unit=room-configurator.service --lines=200 --output=short-iso
codex ALL=(root) NOPASSWD: NOSETENV: ROOM_CONFIGURATOR_CONTROL
SUDOERS
/usr/sbin/visudo -cf "$stage/sudoers"
install -o root -g root -m 0440 "$stage/sudoers" /etc/sudoers.d/room-configurator
/usr/sbin/visudo -cf /etc/sudoers

# The app directory stays writable by codex. root never executes app code as root
# and does not recursively chown or write through anything under that directory.
systemd-analyze verify /etc/systemd/system/room-configurator.service
systemctl daemon-reload
systemctl enable room-configurator.service
# Intentionally NO --now and NO start/restart of the application here.

install -d -o root -g root -m 0755 /var/lib/room-configurator-acme /etc/nginx/sites-available /etc/nginx/sites-enabled
cat > "$stage/http.conf" <<NGINX_HTTP
# room-configurator-managed
server {
    listen 80;
    server_name $DOMAIN;
    access_log /var/log/nginx/room-configurator.access.log;
    error_log /var/log/nginx/room-configurator.error.log;
    location ^~ /.well-known/acme-challenge/ {
        root /var/lib/room-configurator-acme;
        default_type text/plain;
        try_files \$uri =404;
    }
    location / { return 503 "Configurator has not been deployed.\n"; }
}
NGINX_HTTP
install -o root -g root -m 0644 "$stage/http.conf" /etc/nginx/sites-available/room-configurator.conf
if [[ ! -L /etc/nginx/sites-enabled/room-configurator.conf ]]; then
  ln -s /etc/nginx/sites-available/room-configurator.conf /etc/nginx/sites-enabled/room-configurator.conf
fi
/usr/sbin/nginx -t
systemctl enable nginx.service
if systemctl is-active --quiet nginx.service; then systemctl reload nginx.service; else systemctl start nginx.service; fi

# Do not enable/reset a firewall or change SSH/Zabbix/other rules.
# If UFW is already active, allow only the two required web ports.
if command -v ufw >/dev/null && ufw status | grep -Fq 'Status: active'; then
  ufw allow 80/tcp
  ufw allow 443/tcp
fi

# certonly/webroot never edits other Nginx virtual hosts.
# Executing this command accepts Let's Encrypt's subscriber agreement.
certbot certonly --non-interactive --agree-tos --email "$CERT_EMAIL" \
  --webroot -w /var/lib/room-configurator-acme --cert-name "$DOMAIN" -d "$DOMAIN" --keep-until-expiring

cat > "$stage/https.conf" <<NGINX_HTTPS
# room-configurator-managed
server {
    listen 80;
    server_name $DOMAIN;
    location ^~ /.well-known/acme-challenge/ {
        root /var/lib/room-configurator-acme;
        default_type text/plain;
        try_files \$uri =404;
    }
    location / { return 308 https://$DOMAIN\$request_uri; }
}
server {
    listen 443 ssl;
    server_name $DOMAIN;
    ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    server_tokens off;
    client_max_body_size 50m;
    access_log /var/log/nginx/room-configurator.access.log;
    error_log /var/log/nginx/room-configurator.error.log;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;
    location ~ /\. { deny all; }
    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 900s;
        proxy_send_timeout 900s;
        proxy_intercept_errors off;
        error_page 502 504 =503 @not_deployed;
    }
    location @not_deployed {
        default_type text/plain;
        return 503 "Configurator is not running yet.\n";
    }
}
NGINX_HTTPS
install -o root -g root -m 0644 "$stage/https.conf" /etc/nginx/sites-available/room-configurator.conf
/usr/sbin/nginx -t
systemctl reload nginx.service

install -d -o root -g root -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > "$stage/renew-hook" <<RENEW_HOOK
#!/bin/sh
# room-configurator-managed
set -eu
if [ "\${RENEWED_LINEAGE:-}" = '/etc/letsencrypt/live/$DOMAIN' ]; then
    /usr/sbin/nginx -t
    /usr/bin/systemctl reload nginx.service
fi
RENEW_HOOK
install -o root -g root -m 0755 "$stage/renew-hook" /etc/letsencrypt/renewal-hooks/deploy/room-configurator
systemctl enable --now certbot.timer
certbot renew --cert-name "$DOMAIN" --dry-run

printf '\nPrepared HTTPS for %s. Application has NOT been deployed or started.\n' "$DOMAIN"
printf 'Autostart enabled; until current/server.mjs exists the service is skipped.\n'
printf 'After explicit deployment approval, codex can install a release and restart only %s.\n' "$UNIT"
printf 'Do not expose 4173 publicly. Check Timeweb rules for TCP 80/443.\n'
