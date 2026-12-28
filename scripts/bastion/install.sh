#!/usr/bin/env bash
# Bastion installer and updater.
#
#   curl -fsSL https://raw.githubusercontent.com/dadiengalfred/Bastion/main/scripts/bastion/install.sh \
#     | sudo bash -s -- --domain=panel.example.com --email=you@example.com
#
# Builds the Bastion image from source on this server (the community edition: AGPL-3.0, no
# paid code), then runs the panel's own install script with it. Every option after `--` goes
# to that script unchanged (--domain, --email, --bind, --tunnel-token, ...; see
# docker/self-hosted/install.sh --help). Run it again to update: it backs up first, rebuilds
# and restarts, keeping your settings and data.
#
# Environment (optional):
#   BASTION_REPO  Git URL of the source (default: the Bastion repository)
#   BASTION_REF   Branch or tag to build (default: main)
set -euo pipefail

BASTION_REPO=${BASTION_REPO:-https://github.com/dadiengalfred/Bastion.git}
BASTION_REF=${BASTION_REF:-main}
SRC_DIR=/opt/bastion/source
IMAGE_NAME=localhost/bastion-panel

say() { printf '\033[1;38;5;202m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root (sudo -i, or pipe into sudo bash)."

if ! command -v git >/dev/null 2>&1; then
    say "Installing git"
    if command -v apt-get >/dev/null; then apt-get update -qq && apt-get install -y -qq git >/dev/null
    elif command -v dnf >/dev/null; then dnf install -y -q git
    elif command -v apk >/dev/null; then apk add -q git
    else die "install git, then run this again."; fi
fi
if ! command -v docker >/dev/null 2>&1; then
    say "Installing Docker"
    curl -fsSL https://get.docker.com | sh
fi

say "Fetching Bastion source ($BASTION_REF)"
mkdir -p "$(dirname "$SRC_DIR")"
if [ -d "$SRC_DIR/.git" ]; then
    git -C "$SRC_DIR" remote set-url origin "$BASTION_REPO"
    git -C "$SRC_DIR" fetch -q --depth 1 origin "$BASTION_REF"
    git -C "$SRC_DIR" reset -q --hard FETCH_HEAD
else
    rm -rf "$SRC_DIR"
    git clone -q --depth 1 --branch "$BASTION_REF" "$BASTION_REPO" "$SRC_DIR"
fi
SHA=$(git -C "$SRC_DIR" rev-parse --short HEAD)
UPSTREAM=$(tr -d '[:space:]' <"$SRC_DIR/scripts/bastion/UPSTREAM_VERSION")
TAG="${UPSTREAM}-bastion.${SHA}"

# An update: a backup before anything changes.
if command -v serveros-panel >/dev/null 2>&1 && [ -f /opt/serveros/.env ]; then
    say "Backing up the current install"
    serveros-panel backup || die "the backup failed, so nothing was changed. See above."
fi

say "Building $IMAGE_NAME:$TAG (several minutes the first time)"
DOCKER_BUILDKIT=1 docker build -q -f "$SRC_DIR/docker/self-hosted/Dockerfile" \
    --build-arg SERVEROS_VERSION="$TAG" \
    -t "$IMAGE_NAME:$TAG" "$SRC_DIR" >/dev/null

# The image is the one just built, so options choosing another are dropped.
ARGS=()
for arg in "$@"; do
    case "$arg" in
        --image=* | --version=*) say "Ignoring $arg: Bastion runs the image it builds from source." ;;
        *) ARGS+=("$arg") ;;
    esac
done

say "Installing"
bash "$SRC_DIR/docker/self-hosted/install.sh" --image="$IMAGE_NAME" --version="$TAG" ${ARGS[@]+"${ARGS[@]}"}

# Keep the running image and the one before it, for rolling back.
docker image ls "$IMAGE_NAME" --format '{{.CreatedAt}}\t{{.Repository}}:{{.Tag}}' | sort -r | tail -n +3 | cut -f2 |
    xargs -r docker image rm >/dev/null 2>&1 || true

say "Bastion $TAG is running. To update later, run this installer again."
