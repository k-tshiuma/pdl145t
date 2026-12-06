# Stand-in for an Ubuntu 24.04 server on this PC (local test server, installer tests):
# systemd as PID 1 and Docker inside. Needs --privileged; see deploy/local-server/server.sh.
FROM ubuntu:24.04
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q systemd systemd-sysv dbus sudo docker.io >/dev/null \
 && systemctl mask systemd-logind.service getty.target console-getty.service \
 && apt-get clean
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
