#!/usr/bin/env bash
# One-time server setup, run as root on the VPS:
#   bash setup-server.sh <host> <panel-username> '<password-hash>'
# <host> is the base hostname, e.g. 213-199-32-40.sslip.io
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

HOST="$1"
PANEL_USER="$2"
PASSWORD_HASH="$3"
SUPABASE_ENV=/opt/supabase/.env

get() { grep -E "^$1=" "$SUPABASE_ENV" | head -1 | cut -d= -f2-; }

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -yq nodejs
fi
command -v pnpm >/dev/null || npm install -g pnpm@12

if ! command -v caddy >/dev/null; then
  apt-get install -yq debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -yq caddy
fi

mkdir -p /opt/bastion /etc/bastion /etc/caddy/sites
chown ops:ops /opt/bastion

# Secrets are read from Supabase's own .env on this box; they never leave it.
POOLER_TENANT=$(get POOLER_TENANT_ID)
PG_PASS=$(get POSTGRES_PASSWORD)
PG_PASS_ENC=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$PG_PASS")
STUDIO_BASIC=$(printf '%s:%s' "$(get DASHBOARD_USERNAME)" "$(get DASHBOARD_PASSWORD)" | base64 -w0)
SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n')

umask 077
cat > /etc/bastion/bastion.env <<EOF
PANEL_USERNAME=$PANEL_USER
PANEL_PASSWORD_HASH=$PASSWORD_HASH
PANEL_SESSION_SECRET=$SESSION_SECRET
PANEL_ORIGIN=https://panel.$HOST
PANEL_COOKIE_DOMAIN=.$HOST
STUDIO_URL=https://studio.$HOST
SUPABASE_API_URL=https://api.$HOST
SUPABASE_DB_URL=postgres://postgres.$POOLER_TENANT:$PG_PASS_ENC@127.0.0.1:5432/postgres
SUPABASE_COMPOSE_PROJECT=supabase
DOCKER_SOCKET=/var/run/docker.sock
BASTION_DATA_DIR=/var/lib/bastion
BASTION_PROTECTED_PROJECTS=
EOF
chown root:ops /etc/bastion/bastion.env
chmod 640 /etc/bastion/bastion.env

sed -e "s|__HOST__|$HOST|g" -e "s|__STUDIO_BASIC__|$STUDIO_BASIC|g" \
  /opt/bastion/deploy/Caddyfile.template > /etc/caddy/Caddyfile
chown root:caddy /etc/caddy/Caddyfile
chmod 640 /etc/caddy/Caddyfile
install -d -m 755 /etc/caddy/sites
install -o root -g caddy -m 644 /opt/bastion/deploy/engine-apps.caddy /etc/caddy/sites/engine-apps.caddy
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy || systemctl restart caddy

cp /opt/bastion/deploy/bastion.service /etc/systemd/system/bastion.service
systemctl daemon-reload
systemctl enable bastion
echo SETUP_DONE
