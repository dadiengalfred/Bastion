#!/usr/bin/env bash
# One-time, run as root on the server: lets the panel give deployed apps their own HTTPS address.
#   - the panel's user joins the caddy group and owns a folder of per-app site files
#   - the main Caddyfile imports that folder (backed up first; restored if Caddy rejects it)
# Existing sites are untouched: Caddy reloads gracefully and keeps the old config on any error.
set -euo pipefail

PROXY_DIR=/var/lib/bastion-proxy
CADDYFILE=/etc/caddy/Caddyfile
IMPORT_LINE="import ${PROXY_DIR}/*.caddy"
APPS_DOMAIN="${1:?usage: setup-proxy.sh <apps base domain, e.g. 213-199-32-40.sslip.io>}"

usermod -aG caddy ops
install -d -o ops -g caddy -m 2750 "$PROXY_DIR"
# A drop-in, so the main unit still starts on servers without Caddy.
install -d /etc/systemd/system/bastion.service.d
printf '[Service]\nSupplementaryGroups=caddy\n' > /etc/systemd/system/bastion.service.d/proxy.conf
systemctl daemon-reload

if ! grep -qF "$IMPORT_LINE" "$CADDYFILE"; then
  backup="${CADDYFILE}.bak-$(date +%Y%m%d%H%M%S)"
  cp -p "$CADDYFILE" "$backup"
  printf '\n# Apps deployed from the Bastion panel\n%s\n' "$IMPORT_LINE" >> "$CADDYFILE"
  if ! caddy adapt --config "$CADDYFILE" --adapter caddyfile >/dev/null || ! systemctl reload caddy; then
    echo "Caddy rejected the change; restoring $backup" >&2
    cp -p "$backup" "$CADDYFILE"
    systemctl reload caddy || true
    exit 1
  fi
  echo "Caddyfile now imports $PROXY_DIR (backup: $backup)"
fi

# The panel runs `caddy reload` itself, which reads the Caddyfile and the files it imports.
chgrp caddy /etc/caddy/sites/*.caddy 2>/dev/null || true

env_file=/etc/bastion/bastion.env
set_env() {
  if grep -q "^$1=" "$env_file"; then sed -i "s|^$1=.*|$1=$2|" "$env_file"; else echo "$1=$2" >> "$env_file"; fi
}
set_env BASTION_PROXY_DIR "$PROXY_DIR"
set_env BASTION_APPS_DOMAIN "$APPS_DOMAIN"
echo "Done. Deploy the panel again so its service picks up the caddy group."
