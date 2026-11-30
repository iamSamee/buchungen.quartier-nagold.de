#!/usr/bin/env bash
# Manage logins on the server, e.g.:
#   sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh add name@example.com "Vorname Nachname"
#   sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh list
set -euo pipefail
APP_DIR=/var/www/quartier-nagold-buchungen
# Run as the app user so the database keeps the right owner.
if [ "$(id -u)" = 0 ]; then exec sudo -u deploy -H "$0" "$@"; fi
DATA_DIR=$(grep -E '^DATA_DIR=' "$APP_DIR/shared/.env.local" 2>/dev/null | cut -d= -f2- || true)
export DATA_DIR="${DATA_DIR:-$APP_DIR/shared/data}"
exec node --no-warnings "$APP_DIR/current/scripts/user.mjs" "$@"
