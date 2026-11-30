#!/usr/bin/env bash
# Runs on the VPS as user "deploy". Triggered by GitHub Actions via SSH (forced
# command), or manually: sudo -u deploy /var/www/quartier-nagold-buchungen/deploy.sh
#
# Builds the latest origin/main into a fresh release folder and only switches the
# "current" symlink after a successful build, so a broken build never takes the
# app down. The database lives in shared/data and is never touched by deploys.
set -euo pipefail

APP_DIR=/var/www/quartier-nagold-buchungen
REPO_URL=https://github.com/iamSamee/buchungen.quartier-nagold.de.git
BRANCH=main
KEEP_RELEASES=3
PORT=3100

exec 9>"$APP_DIR/.deploy.lock"
flock -n 9 || { echo "Another deploy is running."; exit 1; }

cd "$APP_DIR"
[ -d repo ] || git clone --quiet --bare "$REPO_URL" repo
git -C repo fetch --quiet --force origin "$BRANCH:$BRANCH"
SHA=$(git -C repo rev-parse --short "$BRANCH")
RELEASE="$APP_DIR/releases/$(date +%Y%m%d%H%M%S)-$SHA"

echo "==> Building $SHA into $RELEASE"
mkdir -p "$RELEASE"
git -C repo archive "$BRANCH" | tar -x -C "$RELEASE"
ln -s "$APP_DIR/shared/.env.local" "$RELEASE/.env.local"

cd "$RELEASE"
npm ci --no-audit --no-fund --loglevel=error
npm run build
npm prune --omit=dev --no-audit --no-fund --loglevel=error

# Keep the deploy script itself up to date.
install -m 755 "$RELEASE/deploy/deploy.sh" "$APP_DIR/deploy.sh.new" && mv "$APP_DIR/deploy.sh.new" "$APP_DIR/deploy.sh"

echo "==> Switching to $SHA"
ln -sfn "$RELEASE" "$APP_DIR/current.tmp"
mv -T "$APP_DIR/current.tmp" "$APP_DIR/current"
sudo /usr/bin/systemctl restart quartier-nagold-buchungen

for _ in $(seq 30); do
  if curl -fs -o /dev/null "http://127.0.0.1:$PORT/login"; then
    echo "==> Live: $SHA"
    ls -1dt "$APP_DIR"/releases/*/ | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf
    exit 0
  fi
  sleep 1
done
echo "!! Health check failed for $SHA" >&2
exit 1
