# Test stand-in for a fresh Ubuntu 24.04 server: systemd as PID 1 (needs --privileged).
FROM ubuntu:24.04
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q systemd systemd-sysv dbus sudo docker.io >/dev/null \
 && systemctl mask systemd-logind.service getty.target console-getty.service \
 && apt-get clean
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
