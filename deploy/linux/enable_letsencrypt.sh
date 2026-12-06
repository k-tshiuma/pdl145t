#!/usr/bin/env bash
# Replaces the placeholder certificate with a free Let's Encrypt certificate for
# births.<domain>, stats.<domain> and admin.<domain>, renewed automatically.
#
#   sudo /opt/bcs/deploy/linux/enable_letsencrypt.sh --email you@example.cd [--staging]
#
# Needs: the three names pointing to this server in DNS, and port 80 reachable from the
# internet (Let's Encrypt checks a file served over HTTP). --staging uses the test CA.
set -euo pipefail
DEST=/opt/bcs
EMAIL="" STAGING=""
while [ $# -gt 0 ]; do
  case "$1" in
    --email) EMAIL=$2; shift 2 ;;
    --staging) STAGING=--staging; shift ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ -n "$EMAIL" ] || { echo "--email is required (expiry warnings go there)" >&2; exit 2; }
DOMAIN=$(sed -n 's/^BCS_DOMAIN=//p' "$DEST/deploy/.env" | tail -1)

certbot certonly --webroot -w /var/www/letsencrypt --cert-name bcs --non-interactive --agree-tos \
  --email "$EMAIL" $STAGING -d "births.$DOMAIN" -d "stats.$DOMAIN" -d "admin.$DOMAIN"

# Apache reloads after each automatic renewal (certbot's timer runs twice a day).
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload apache2\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-apache.sh
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-apache.sh

# install.sh picks up /etc/letsencrypt/live/bcs and regenerates the Apache site.
sed -i '/^BCS_CERT_FILE=/d; /^BCS_CERT_KEY=/d' "$DEST/deploy/.env"
"$DEST/deploy/linux/install.sh" --no-firewall >/dev/null
echo "certificate installed for births.$DOMAIN, stats.$DOMAIN, admin.$DOMAIN; renewal is automatic"
