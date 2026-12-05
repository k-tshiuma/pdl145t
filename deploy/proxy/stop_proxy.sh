#!/usr/bin/env bash
# Stop the BCS reverse proxy started by start_proxy.sh. Only the process recorded in its
# own PID file is stopped; XAMPP's Apache keeps running.
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PIDFILE=${BCS_LOG_DIR:-$ROOT/.run-logs/proxy}/httpd.pid
[ -f "$PIDFILE" ] || { echo "proxy not running (no $PIDFILE)"; exit 0; }
PID=$(tr -d '\r\n' < "$PIDFILE")
taskkill //F //T //PID "$PID" >/dev/null 2>&1 && echo "stopped proxy (pid $PID)" || echo "proxy pid $PID was not running"
rm -f "$PIDFILE"
