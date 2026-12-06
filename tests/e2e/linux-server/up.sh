#!/usr/bin/env bash
# Stands up a fresh Ubuntu 24.04 "server" (container with systemd and its own Docker) and
# installs a release on it with deploy/linux/install.sh, for tests/e2e/linux_server.py.
#   tests/e2e/linux-server/up.sh <release.tar.gz>      HTTPS on 127.0.0.1:9543, HTTP on :9180
#   tests/e2e/linux-server/up.sh --down                remove the container and its data
# Needs Docker with privileged containers. Install log: .run-logs/linux-install.log
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash: keep /sys/fs/cgroup as is
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
NAME=bcs-linux-test
docker rm -f $NAME >/dev/null 2>&1 || true
docker volume rm $NAME-docker >/dev/null 2>&1 || true
[ "${1:-}" = --down ] && { echo "removed"; exit 0; }
RELEASE=${1:?usage: up.sh <release.tar.gz>}

docker build -q -t bcs-ubuntu-systemd:24.04 "$(cd "$ROOT/deploy/local-server" && { pwd -W 2>/dev/null || pwd; })" >/dev/null
docker run -d --name $NAME --hostname bcs-server --privileged --cgroupns=host \
  -v /sys/fs/cgroup:/sys/fs/cgroup:rw -v $NAME-docker:/var/lib/docker --tmpfs /run --tmpfs /run/lock \
  -p 127.0.0.1:9543:443 -p 127.0.0.1:9180:80 bcs-ubuntu-systemd:24.04 >/dev/null
for _ in $(seq 1 30); do
  case "$(docker exec $NAME systemctl is-system-running 2>/dev/null)" in running|degraded) break ;; esac; sleep 2
done
# Docker inside Docker cannot use overlay layers here; and reuse the host's PostgreSQL image.
docker exec $NAME sh -c 'echo "{\"storage-driver\":\"vfs\"}" > /etc/docker/daemon.json && systemctl restart docker'
docker save postgres:16 | docker exec -i $NAME docker load >/dev/null

docker cp "$RELEASE" $NAME:/root/release.tar.gz
mkdir -p "$ROOT/.run-logs"
docker exec $NAME bash -c 'cd /root && tar -xzf release.tar.gz && ./bcs/deploy/linux/install.sh --domain bcs-test.local' \
  > "$ROOT/.run-logs/linux-install.log" 2>&1 && echo "installed" || { echo "install FAILED"; tail -30 "$ROOT/.run-logs/linux-install.log"; exit 1; }
