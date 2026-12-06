#!/usr/bin/env bash
# Local test server: the production Linux installation (deploy/linux/install.sh) running in
# an Ubuntu 24.04 container on this PC, with all three apps:
#   https://births.bcs.localhost:9443   https://stats.bcs.localhost:9443   https://admin.bcs.localhost:9443
#
#   deploy/local-server/server.sh up [--dirty]   create it, or upgrade it to the current commit
#                                                (--dirty: the working tree, uncommitted changes too)
#   deploy/local-server/server.sh settings       apply deploy/local-server/local.env, send a test alert
#   deploy/local-server/server.sh super-admin USERNAME FIRST LAST   first super administrator
#   deploy/local-server/server.sh backups        copy the server's backups to ../_backups/bcs-local
#   deploy/local-server/server.sh status | stop | start | shell | logs [unit]
#   deploy/local-server/server.sh destroy        delete it and its database (backups are kept)
#
# Data lives in the container and the Docker volume bcs-local-docker; backups in the volume
# bcs-local-backups. Both survive restarts of the container, Docker Desktop and the PC.
# Needs Docker Desktop (privileged containers) and Git Bash.
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash: keep Linux paths (/opt/bcs...) as they are
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
NAME=bcs-local
DOMAIN=bcs.localhost
PORT=9443
LOCAL_ENV=$HERE/local.env
win() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }   # host path for Docker on Windows
in_server() { docker exec $NAME bash -c "$*"; }
exists() { docker container inspect $NAME >/dev/null 2>&1; }
need() { exists || { echo "no local server yet: run '$0 up'" >&2; exit 1; }; }

wait_systemd() {
  for _ in $(seq 1 60); do
    case "$(docker exec $NAME systemctl is-system-running 2>/dev/null || true)" in running|degraded) return ;; esac
    sleep 2
  done
  echo "systemd did not start in the container" >&2; exit 1
}

# Settings from local.env (git-ignored: e-mail address, Gmail app password) into the
# server's deploy/.env. Only BCS_* lines are applied.
apply_settings() {
  [ -f "$LOCAL_ENV" ] || return 0
  grep -E '^BCS_[A-Z_]+=' "$LOCAL_ENV" | tr -d '\r' | while IFS='=' read -r key value; do
    [ -n "$value" ] || continue
    printf '%s\n' "$value" | docker exec -i $NAME bash -c "v=\$(cat); f=/opt/bcs/deploy/.env; \
      grep -v '^$key=' \$f > \$f.new; printf '%s=%s\n' '$key' \"\$v\" >> \$f.new; \
      cat \$f.new > \$f; rm \$f.new"
  done
}

create() {
  echo "== creating the local server (first time: about 15 minutes)"
  docker build -q -t bcs-ubuntu-systemd:24.04 "$(win "$HERE")" >/dev/null
  # Backups in a volume of their own (no Windows folder sharing needed); `backups` copies them out.
  docker run -d --name $NAME --hostname bcs-local --restart unless-stopped --privileged --cgroupns=host \
    -v /sys/fs/cgroup:/sys/fs/cgroup:rw -v $NAME-docker:/var/lib/docker -v $NAME-backups:/var/backups/bcs \
    --tmpfs /run --tmpfs /run/lock \
    -p 127.0.0.1:$PORT:443 -p 127.0.0.1:9080:80 bcs-ubuntu-systemd:24.04 >/dev/null
  wait_systemd
  # Docker inside Docker cannot use overlay layers here; reuse this PC's PostgreSQL image.
  in_server 'echo "{\"storage-driver\":\"vfs\"}" > /etc/docker/daemon.json && systemctl restart docker'
  docker image inspect postgres:16 >/dev/null 2>&1 || docker pull -q postgres:16 >/dev/null
  docker save postgres:16 | docker exec -i $NAME docker load >/dev/null
}

up() {
  local dirty=""
  [ "${1:-}" = --dirty ] && dirty=--allow-dirty
  # The development certificate (*.bcs.localhost), shared with the Windows proxy.
  [ -f "$ROOT/deploy/proxy/certs/bcs-dev.crt" ] || "$ROOT/admin/backend/.venv/Scripts/python" "$ROOT/deploy/proxy/make_dev_cert.py"
  echo "== building the release"
  local release
  release=$("$ROOT/deploy/linux/make_release.sh" $dirty | sed -n 's/^release: \(.*\) (.*/\1/p')
  [ -f "$release" ] || { echo "release build failed" >&2; exit 1; }
  exists || create
  docker start $NAME >/dev/null 2>&1 || true
  wait_systemd
  in_server 'mkdir -p /etc/bcs/tls && chmod 700 /etc/bcs/tls'
  docker cp "$(win "$ROOT/deploy/proxy/certs/bcs-dev.crt")" $NAME:/etc/bcs/tls/local.crt
  docker cp "$(win "$ROOT/deploy/proxy/certs/bcs-dev.key")" $NAME:/etc/bcs/tls/local.key
  docker cp "$(win "$release")" $NAME:/root/release.tar.gz
  echo "== installing $(basename "$release") (log: .run-logs/local-server-install.log)"
  mkdir -p "$ROOT/.run-logs"
  if ! in_server "cd /root && rm -rf bcs && tar -xzf release.tar.gz && ./bcs/deploy/linux/install.sh \
        --domain $DOMAIN --public-port $PORT --cert /etc/bcs/tls/local.crt --key /etc/bcs/tls/local.key" \
        > "$ROOT/.run-logs/local-server-install.log" 2>&1; then
    tail -25 "$ROOT/.run-logs/local-server-install.log"; echo "install FAILED" >&2; exit 1
  fi
  apply_settings
  grep -E '^(OK|FAIL)' "$ROOT/.run-logs/local-server-install.log" || true
  echo
  echo "Local server ready: https://births.$DOMAIN:$PORT  https://stats.$DOMAIN:$PORT  https://admin.$DOMAIN:$PORT"
}

case "${1:-}" in
  up) shift; up "$@" ;;
  settings)
    need
    [ -f "$LOCAL_ENV" ] || { echo "create $LOCAL_ENV first (copy local.env.example)" >&2; exit 1; }
    apply_settings
    in_server 'cd /opt/bcs && database/.venv/bin/python database/ops/alert.py test' ;;
  super-admin)
    need; shift
    [ $# = 3 ] || { echo "usage: $0 super-admin USERNAME FIRST LAST" >&2; exit 2; }
    in_server "cd /opt/bcs/admin/backend && sudo -u bcs .venv/bin/python scripts/create_super_admin.py \
      --username '$1' --first-name '$2' --last-name '$3'" ;;
  status)
    need
    in_server 'systemctl is-active bcs-admin bcs-births bcs-stats apache2 | paste -sd" "; \
      systemctl list-timers "bcs-*" --no-pager | head -4; \
      systemctl start bcs-job@healthcheck.service 2>/dev/null; \
      journalctl -u bcs-job@healthcheck -n 14 --no-pager -o cat | grep -E "^(OK|FAIL)"' ;;
  stop) need; docker stop $NAME >/dev/null && echo stopped ;;
  start) need; docker start $NAME >/dev/null && wait_systemd && echo "started: https://births.$DOMAIN:$PORT" ;;
  shell) need; docker exec -it $NAME bash ;;
  logs) need; in_server "journalctl -u ${2:-bcs-births} -n 50 --no-pager -o cat" ;;
  backups)
    need
    mkdir -p "$ROOT/../_backups/bcs-local"
    docker cp $NAME:/var/backups/bcs/. "$(win "$ROOT/../_backups/bcs-local")"
    ls "$ROOT/../_backups/bcs-local" ;;
  destroy)
    docker rm -f $NAME >/dev/null 2>&1 || true
    docker volume rm $NAME-docker >/dev/null 2>&1 || true
    echo "local server deleted (backups kept in the Docker volume $NAME-backups;" \
         "remove it with: docker volume rm $NAME-backups)" ;;
  *) sed -n '2,18p' "$0"; exit 2 ;;
esac
