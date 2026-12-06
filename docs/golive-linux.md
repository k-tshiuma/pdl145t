# Going live on a Linux server

Production runs on one **Ubuntu 24.04 LTS** server (decided 2026-12-06). The domain name is
not chosen yet: everything below takes it as a single setting, written here as
`<domain>`; the apps will be `births.<domain>`, `stats.<domain>` and `admin.<domain>`.

Scripts: `deploy/linux/`. The development PC keeps its Windows set-up
(`docs/phase6-operations.md`).

## What the server runs

| Part | How | Restarts |
| --- | --- | --- |
| PostgreSQL 16 | Docker container `bcs-postgres`, port 5432 on 127.0.0.1 only | Docker, at boot and on failure |
| Login + Administration API | systemd `bcs-admin`, 127.0.0.1:3003, user `bcs` | systemd, at boot and on failure |
| Births API | systemd `bcs-births`, 127.0.0.1:3001, user `bcs` | same |
| Statistics API | systemd `bcs-stats`, 127.0.0.1:3002, user `bcs` | same |
| Web apps + HTTPS | Apache 2.4 from Ubuntu, ports 80 (redirect) and 443 | systemd |
| Backup | timer `bcs-backup.timer`, daily 02:00 | missed runs catch up |
| Restore check | timer `bcs-restore-check.timer`, Sundays 03:00 | same |
| Health check | timer `bcs-healthcheck.timer`, every 15 minutes | same |
| Security updates | Ubuntu `unattended-upgrades`, daily (Apache, OpenSSL…) | — |
| Firewall | `ufw`: only SSH, 80 and 443 accepted | — |

The APIs run as an unprivileged `bcs` user with a read-only view of the system
(`ProtectSystem=strict`); Births can write only its certificate PDFs and its log. The
maintenance jobs run as root because they drive the database container.

## 1. Build a release (development PC)

```sh
deploy/linux/make_release.sh          # from a clean, committed working tree
```

Writes `../_releases/bcs-<date>-<commit>.tar.gz` and its `.sha256`: the committed sources
(never `.env` files, keys or data) plus the built web apps and the compiled Births API, so
the server needs no build tools. `--allow-dirty` builds the working tree for tests only.

## 2. Install (server)

Copy the archive to the server, then:

```sh
sha256sum -c bcs-<date>-<commit>.tar.gz.sha256
tar -xzf bcs-<date>-<commit>.tar.gz
sudo ./bcs/deploy/linux/install.sh --domain <domain>
```

Options: `--timezone` (default `Africa/Kinshasa`), `--ssh-port` (default 22: the firewall
keeps only this SSH port open, so **check it before installing over SSH**), `--cert`/`--key`
for a certificate bought elsewhere.

The first install:

- installs Apache, Docker, Python, Node.js 24 LTS (official build, checksum verified),
  certbot, ufw and automatic security updates;
- creates the `bcs` user and copies the release to `/opt/bcs`;
- generates random database passwords (`/opt/bcs/deploy/.env`) and the token signing keys
  (`/opt/bcs/deploy/keys`), readable by root and `bcs` only;
- starts PostgreSQL, applies the schema migrations, creates the service roles and loads
  the reference geography (26 provinces, territories and cities, OCHA p-codes) — **no
  test data**;
- installs the services, timers and Apache site, a **self-signed placeholder
  certificate** until step 4, and the firewall;
- runs a first backup, restore check and health check, and prints the result.

Then create the first super administrator; the command prints a one-time password, and
the account must choose its own password at first sign-in:

```sh
cd /opt/bcs/admin/backend
sudo -u bcs .venv/bin/python scripts/create_super_admin.py --username <user> --first-name <first> --last-name <last>
```

Everything else — provinces' clinics, administrators, staff — is created in the
Administration app.

## 3. DNS

Point `births.<domain>`, `stats.<domain>` and `admin.<domain>` (A records) to the
server's public address.

## 4. Real certificate (Let's Encrypt, free, renewed automatically)

Once DNS answers and port 80 is reachable from the internet:

```sh
sudo /opt/bcs/deploy/linux/enable_letsencrypt.sh --email <address for expiry warnings>
```

It requests one certificate for the three names, switches Apache to it, and reloads
Apache after each automatic renewal. Try `--staging` first to avoid Let's Encrypt's rate
limits while testing. A certificate bought elsewhere: `install.sh --cert <fullchain> --key <key>`.

The certificate's QR codes point to `https://births.<domain>/verifier/…`
(`VERIFY_BASE_URL`, set by the installer from the domain). Certificates printed before
the domain is final carry the placeholder address.

## 5. Off-machine backups

Backups are written to `/var/backups/bcs` (`BCS_BACKUP_DIR`). Where the copy goes is not
decided yet; the backup job runs any command set as `BCS_BACKUP_COPY_CMD` in
`/opt/bcs/deploy/.env`, with the new backup folder as its last argument, and fails if the
copy fails. Whatever the destination, **encrypt before the data leaves the server**: the
backups hold every family's personal data and the password hashes. Options:

| Destination | Tool | Example `BCS_BACKUP_COPY_CMD` |
| --- | --- | --- |
| S3-compatible or Google Drive | `restic` (encrypted, deduplicated) | a script running `restic backup "$1"` with `RESTIC_REPOSITORY` and `RESTIC_PASSWORD_FILE` |
| Another server or NAS | `restic` over SFTP, or `rsync` to an encrypted volume | same, with an `sftp:` repository |
| External drive | `restic` to the mounted drive | same, with a local repository |

Keep the restic password outside the server too: without it the copies cannot be read.

## Time zones

Each clinic has a time zone (migration `0006`): the DRC's two zones are `Africa/Kinshasa`
(UTC+1: Kinshasa, Kongo-Central, Kwango, Kwilu, Mai-Ndombe, Équateur, Mongala, Nord-Ubangi,
Sud-Ubangi, Tshuapa) and `Africa/Lubumbashi` (UTC+2: all other provinces). A clinic takes
its province's zone unless another is chosen on its form in the Administration app (for a
clinic that follows the neighbouring zone); moved to another province, it takes the new
province's zone unless one is chosen. Certificates print the registration and issue dates
in the clinic's zone; birth times are stored as the clinic's local time and printed as
entered. The server's own time zone (`--timezone`, default `Africa/Kinshasa`) only affects
logs and the times of the scheduled jobs. Test: `tests/e2e/clinic_timezone.py`.

## Upgrades

Build a new release, copy it, unpack it and run `sudo ./bcs/deploy/linux/install.sh`
(no options needed: the domain and certificate are remembered). Secrets, keys, data,
certificates and logs are kept; migrations run; the services restart. Take a backup
first: `sudo systemctl start bcs-job@backup`.

## Day to day

| Task | Command |
| --- | --- |
| State of everything | `systemctl status bcs-admin bcs-births bcs-stats apache2` |
| Last health check | `journalctl -u bcs-job@healthcheck -n 20` |
| Failed jobs or services | `systemctl --failed` |
| Next timer runs | `systemctl list-timers 'bcs-*'` |
| Backup now | `sudo systemctl start bcs-job@backup` |
| API logs | `journalctl -u bcs-births -f` (and `bcs-admin`, `bcs-stats`) |
| Web logs | `/var/log/apache2/bcs-*.log` |

### Alerts

A failed job (backup, restore check, health check) or an API that systemd gives up
restarting sends an e-mail (`database/ops/alert.py`, unit `bcs-alert@`), then one more when
it works again; reminders every 6 hours (`BCS_ALERT_REPEAT_HOURS`) while it keeps failing.
Every alert is also written to `/opt/bcs/.run-logs/ops/alerts.log`. Settings in
`/opt/bcs/deploy/.env`: `BCS_ALERT_EMAIL` (or `install.sh --alert-email`), and the account
that sends: `BCS_SMTP_USER`, `BCS_SMTP_PASSWORD` (Gmail: an app password), optionally
`BCS_SMTP_HOST` / `BCS_SMTP_PORT` (default smtp.gmail.com:587, STARTTLS). Test:
`sudo /opt/bcs/database/.venv/bin/python /opt/bcs/database/ops/alert.py test`.

## Local test server

Until there is a domain, the same installation runs on the development PC:
`docs/local-server.md` (`deploy/local-server/server.sh`, `--public-port 9443`).

## Testing the procedure

The installer is tested on a fresh Ubuntu 24.04 system: a privileged container with systemd
and its own Docker, standing in for the server (development PC, Docker Desktop):

```sh
deploy/linux/make_release.sh --allow-dirty                  # or a committed release
tests/e2e/linux-server/up.sh ../_releases/bcs-<…>.tar.gz    # fresh server + install.sh
admin/backend/.venv/Scripts/python tests/e2e/linux_server.py
tests/e2e/linux-server/up.sh --down
```

`linux_server.py` goes through Apache like a browser: services, boot start, `bcs` user,
local-only ports, secret permissions, no test data, HTTP→HTTPS, security headers, first
super administrator, a clinic and a nurse created in the Administration app, a
registration, its certificate (dates in the server's time zone) and its QR verification,
a crashed API restarted, and a reboot after which everything comes back. Let's Encrypt
cannot be tested this way (it needs a public domain): use `--staging` on the real server.
