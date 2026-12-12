#!/usr/bin/env bash
# Ship the current working tree to the VPS, build there, restart the service.
# The previous build is kept in /opt/bastion.prev and restored if anything fails.
#   ./deploy/deploy.sh            (uses the `vps` host alias from ~/.ssh/config)
#   ./deploy/deploy.sh rollback   (puts the previous build back)
set -euo pipefail
TARGET="${DEPLOY_HOST:-vps}"
cd "$(dirname "$0")/.."

if [ "${1:-}" = "rollback" ]; then
  ssh "$TARGET" 'set -e
    test -d /opt/bastion.prev
    rm -rf /opt/bastion.failed && mv /opt/bastion /opt/bastion.failed && cp -a /opt/bastion.prev /opt/bastion
    systemctl restart bastion && sleep 2 && systemctl is-active bastion'
  exit 0
fi

ssh "$TARGET" 'rm -rf /opt/bastion.prev && cp -a /opt/bastion /opt/bastion.prev'

rsync -az --delete \
  --exclude node_modules --exclude .next --exclude .git --exclude '.env*' --exclude .data \
  ./ "$TARGET:/opt/bastion/"

ssh "$TARGET" 'set -e
  install -m 644 /opt/bastion/deploy/bastion.service /etc/systemd/system/bastion.service
  systemctl daemon-reload
  chown -R ops:ops /opt/bastion
  if ! sudo -u ops -H bash -lc "cd /opt/bastion && pnpm install --frozen-lockfile && pnpm build"; then
    echo "Build failed; restoring the previous version." >&2
    rm -rf /opt/bastion && cp -a /opt/bastion.prev /opt/bastion
    exit 1
  fi
  systemctl restart bastion
  sleep 3
  systemctl is-active bastion'
