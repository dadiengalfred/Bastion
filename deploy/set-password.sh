#!/usr/bin/env bash
# Break-glass: set a panel account's password on the server (creates it as an owner if missing).
# The password travels only over SSH stdin, never in a command line or shell history.
#   ./deploy/set-password.sh [username] [--reset-2fa]
set -euo pipefail
TARGET="${DEPLOY_HOST:-vps}"
USERNAME="${1:-}"
EXTRA="${2:-}"
if [ -z "$USERNAME" ]; then read -r -p "Username: " USERNAME; fi

read -r -s -p "New password for $USERNAME: " PW1; echo
read -r -s -p "Type it again: " PW2; echo
if [ "$PW1" != "$PW2" ]; then echo "Passwords don't match. Nothing changed."; exit 1; fi
if [ "${#PW1}" -lt 12 ]; then echo "Too short: use at least 12 characters. Nothing changed."; exit 1; fi

printf '%s\n' "$PW1" | ssh "$TARGET" \
  "cd /opt/bastion && sudo -u ops env BASTION_DATA_DIR=/var/lib/bastion node --no-warnings scripts/reset-account.mts '$USERNAME' $EXTRA"
unset PW1 PW2
