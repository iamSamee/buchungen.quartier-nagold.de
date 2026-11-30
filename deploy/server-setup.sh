#!/usr/bin/env bash
# One-time setup of the booking app on the VPS. Run as root:
#
#   curl -fsSL https://raw.githubusercontent.com/iamSamee/buchungen.quartier-nagold.de/main/deploy/server-setup.sh | sudo bash
#
# Safe to run again: every step checks whether it was already done.
# It sets up: app folder + settings (SMTP copied from the website), systemd service, deploy permissions, the
# GitHub deploy key (forced command), the first build, Caddy for
# buchungen.quartier-nagold.de, and the website's link to the booking app.
set -euo pipefail

APP_DIR=/var/www/quartier-nagold-buchungen
RAW=https://raw.githubusercontent.com/iamSamee/buchungen.quartier-nagold.de/main
DOMAIN=buchungen.quartier-nagold.de
PORT=3100
SITE_ENV=/var/www/quartier-nagold/shared/.env.local
CADDYFILE=/etc/caddy/Caddyfile
CI_KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIl7prI1C82e94zre/R40v4sQpqulDgjL75t4Pqixuj0 buchungen-ci-deploy'

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[31m!! %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Bitte als root ausführen (sudo)."
id deploy >/dev/null 2>&1 || die "Benutzer 'deploy' fehlt (wird von der Website genutzt)."
command -v node >/dev/null || die "Node.js ist nicht installiert."
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || die "Node.js 22.13 oder neuer nötig (installiert: $(node -v)). Die Buchungs-App nutzt das eingebaute SQLite."

say "Ordner und Zugangsdaten"
mkdir -p "$APP_DIR/releases" "$APP_DIR/shared/data"
ENV_FILE="$APP_DIR/shared/.env.local"
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<ENV
APP_URL=https://$DOMAIN
DATA_DIR=$APP_DIR/shared/data
INTAKE_API_KEY=$(openssl rand -hex 32)
ENV
  echo "angelegt: $ENV_FILE"
else
  echo "vorhanden: $ENV_FILE"
fi
grep -q '^APP_URL=' "$ENV_FILE" || echo "APP_URL=https://$DOMAIN" >> "$ENV_FILE"
# E-Mail (Passwort zurücksetzen): SMTP-Zugang der Website übernehmen.
if ! grep -q '^SMTP_HOST=' "$ENV_FILE" && [ -f "$SITE_ENV" ]; then
  { echo; echo "# E-Mail-Versand (von der Website übernommen)"; grep -E '^SMTP_(HOST|PORT|ENCRYPTION|USER|PASSWORD|FROM_EMAIL|FROM_NAME)=' "$SITE_ENV"; } >> "$ENV_FILE"
  echo "SMTP-Zugang von der Website übernommen"
fi
INTAKE_API_KEY=$(grep -E '^INTAKE_API_KEY=' "$ENV_FILE" | cut -d= -f2-)
chown -R deploy:deploy "$APP_DIR"
chmod 600 "$ENV_FILE"

say "Deploy-Skript und Dienst"
curl -fsSL "$RAW/deploy/deploy.sh" -o "$APP_DIR/deploy.sh"
chmod 755 "$APP_DIR/deploy.sh"
chown deploy:deploy "$APP_DIR/deploy.sh"
curl -fsSL "$RAW/deploy/quartier-nagold-buchungen.service" -o /etc/systemd/system/quartier-nagold-buchungen.service
systemctl daemon-reload
systemctl enable quartier-nagold-buchungen >/dev/null 2>&1

SUDOERS=/etc/sudoers.d/quartier-nagold-buchungen
echo 'deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart quartier-nagold-buchungen' > "$SUDOERS.tmp"
chmod 440 "$SUDOERS.tmp"
visudo -cf "$SUDOERS.tmp" >/dev/null && mv "$SUDOERS.tmp" "$SUDOERS"

say "GitHub-Deploy-Schlüssel (darf nur deploy.sh ausführen)"
DEPLOY_HOME=$(getent passwd deploy | cut -d: -f6)
AUTH="$DEPLOY_HOME/.ssh/authorized_keys"
install -d -m 700 -o deploy -g deploy "$DEPLOY_HOME/.ssh"
touch "$AUTH"
if ! grep -qF "${CI_KEY#ssh-ed25519 }" "$AUTH"; then
  echo "command=\"$APP_DIR/deploy.sh\",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty $CI_KEY" >> "$AUTH"
  echo "hinzugefügt"
else
  echo "vorhanden"
fi
chown deploy:deploy "$AUTH"
chmod 600 "$AUTH"

say "Erster Build (dauert 1-3 Minuten)"
sudo -u deploy -H "$APP_DIR/deploy.sh"

say "Caddy: https://$DOMAIN"
if ! grep -q "^$DOMAIN" "$CADDYFILE"; then
  cp "$CADDYFILE" "$CADDYFILE.bak-$(date +%Y%m%d%H%M%S)"
  cat >> "$CADDYFILE" <<CADDY

# Buchungsverwaltung (separate App)
$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:$PORT
}
CADDY
  if caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1; then
    systemctl reload caddy
    echo "eingetragen und neu geladen"
  else
    LATEST=$(ls -1t "$CADDYFILE".bak-* | head -1)
    cp "$LATEST" "$CADDYFILE"
    die "Caddy-Konfiguration ungültig - alte Version wiederhergestellt."
  fi
else
  echo "bereits eingetragen"
fi

say "Website mit der Buchungsverwaltung verbinden"
if [ -f "$SITE_ENV" ]; then
  if ! grep -q '^BOOKING_INTAKE_URL=' "$SITE_ENV"; then
    printf '\n# Anfragen zusätzlich an die Buchungsverwaltung\nBOOKING_INTAKE_URL=http://127.0.0.1:%s/api/anfragen\nBOOKING_INTAKE_KEY=%s\n' "$PORT" "$INTAKE_API_KEY" >> "$SITE_ENV"
    systemctl restart quartier-nagold
    echo "verbunden, Website neu gestartet"
  else
    echo "bereits verbunden"
  fi
else
  echo "Hinweis: $SITE_ENV nicht gefunden - Website nicht verbunden."
fi

say "Fertig"
echo "Buchungsverwaltung: https://$DOMAIN"
if [ "$(sudo -u deploy -H "$APP_DIR/current/deploy/user.sh" list | grep -c @ || true)" = 0 ]; then
  echo
  echo "Noch kein Benutzer. Anlegen mit:"
  echo "    sudo $APP_DIR/current/deploy/user.sh add name@example.com \"Vorname Nachname\""
fi
# Restart so changed settings (SMTP, APP_URL) are picked up.
systemctl restart quartier-nagold-buchungen
