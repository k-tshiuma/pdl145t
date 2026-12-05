#!/usr/bin/env bash
# Start the BCS reverse proxy: a separate Apache instance from XAMPP's binaries, with its
# own configuration, port and logs (XAMPP's own Apache on 80/443 is not touched).
#
# Defaults suit local testing: https://births.bcs.localhost:8443 etc. with the self-signed
# certificate from make_dev_cert.py. On a server, set BCS_DOMAIN, BCS_HTTPS_PORT=443 and
# the certificate paths. Run from the repository root.
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd -W 2>/dev/null || pwd)
export BCS_ROOT=${ROOT//\\//}
export BCS_DOMAIN=${BCS_DOMAIN:-bcs.localhost}
export BCS_HTTPS_PORT=${BCS_HTTPS_PORT:-8443}
export BCS_CERT_FILE=${BCS_CERT_FILE:-$BCS_ROOT/deploy/proxy/certs/bcs-dev.crt}
export BCS_CERT_KEY=${BCS_CERT_KEY:-$BCS_ROOT/deploy/proxy/certs/bcs-dev.key}
export BCS_LOG_DIR=${BCS_LOG_DIR:-$BCS_ROOT/.run-logs/proxy}
HTTPD=${HTTPD:-/c/xampp/apache/bin/httpd.exe}

mkdir -p "$BCS_LOG_DIR"
for app in births/frontend statistics/frontend admin/frontend; do
  [ -f "$app/dist/index.html" ] || { echo "$app/dist missing — run 'npm run build' in $app"; exit 1; }
done
[ -f "$BCS_CERT_FILE" ] || { echo "certificate missing — run deploy/proxy/make_dev_cert.py"; exit 1; }

"$HTTPD" -t -f "$BCS_ROOT/deploy/proxy/bcs-httpd.conf"
nohup "$HTTPD" -f "$BCS_ROOT/deploy/proxy/bcs-httpd.conf" >"$BCS_LOG_DIR/httpd-console.log" 2>&1 &
for i in $(seq 1 20); do
  curl -sk -o /dev/null "https://127.0.0.1:$BCS_HTTPS_PORT/" && { echo "proxy up: https://births.$BCS_DOMAIN:$BCS_HTTPS_PORT  https://stats.$BCS_DOMAIN:$BCS_HTTPS_PORT  https://admin.$BCS_DOMAIN:$BCS_HTTPS_PORT"; exit 0; }
  sleep 1
done
echo "proxy did not start; see $BCS_LOG_DIR"; exit 1
