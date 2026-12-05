# Phase 6 — Production readiness and operations

BCS now has one HTTPS entry point for its three apps, nightly-backup and restore-check
scripts, a health check, and no legacy SQLite or Node code. This page is the runbook.

## Architecture

```
browser ──HTTPS──> Apache (deploy/proxy/bcs-httpd.conf)
                     births.<domain>  → births/frontend/dist   /api/auth → :3003  /api → :3001 (Births, Node)
                     stats.<domain>   → statistics/frontend/dist /api/auth → :3003 /api → :3002 (Statistics, Python)
                     admin.<domain>   → admin/frontend/dist     /api → :3003 (Login + Administration, Python)
APIs listen on 127.0.0.1 only ──> PostgreSQL 16 (Docker, 127.0.0.1:5432)
```

Each app has its own address, so the refresh cookie (scoped to `/api/auth`) stays
same-origin. The APIs trust `X-Forwarded-For` from 127.0.0.1 only, so rate limits and
audit entries see the real client address.

## Reverse proxy

A standalone Apache instance runs from XAMPP's binaries with its own configuration, port
and logs. **XAMPP's own Apache (ports 80/443, other projects) is not touched.**

```sh
admin/backend/.venv/Scripts/python deploy/proxy/make_dev_cert.py   # once: self-signed certificate (local testing)
(cd births/frontend && npm run build) && (cd statistics/frontend && npm run build) && (cd admin/frontend && npm run build)
bash deploy/proxy/start_proxy.sh     # https://births.bcs.localhost:8443, stats…, admin…
bash deploy/proxy/stop_proxy.sh
```

- TLS 1.2/1.3 only; HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.
- Logs: `.run-logs/proxy/proxy-{access,error}.YYYY-MM-DD.log`, a new file each day.
- Browsers resolve `*.localhost` to this machine. Windows programs that use the system
  resolver (Python, PowerShell) do not: for those, add hosts entries or connect to
  127.0.0.1 with a `Host` header, as `healthcheck.py` does.

## Backups

```sh
database/.venv/Scripts/python database/ops/backup.py          # nightly
database/.venv/Scripts/python database/ops/restore_check.py   # weekly
```

| File | Content |
| --- | --- |
| `bcs.dump` | the `bcs` database (`pg_dump -Fc`) |
| `globals.sql` | roles and memberships (contains password hashes) |
| `certificates.zip` | the certificate PDFs |
| `SHA256SUMS` | checksums of the three |

- Location: `BCS_BACKUP_DIR` (default `../_backups/bcs`, outside the repository), one folder
  per run. Retention: the 14 most recent plus the first of each of the last 12 months.
- **The backups hold personal data and password hashes**: keep them on an encrypted disk,
  restrict access, and copy them off the machine.
- `restore_check.py` restores the latest backup into a **new, empty PostgreSQL container**,
  then checks the schema version, tables, grants and audit chain, and removes the container.
  Result appended to `restore-checks.log`. First run: OK in 29 s. A deliberately damaged
  backup was rejected.

### Restoring for real

On a fresh PostgreSQL 16 server (or `docker compose -f deploy/docker-compose.yml up -d`
after removing the old volume):

```sh
psql -U postgres -f globals.sql
createdb -U postgres -O bcs_owner bcs
pg_restore -U postgres -d bcs --exit-on-error bcs.dump
# certificates: unzip certificates.zip into births/backend/data/certificates
```

Then set the service passwords again with `database/bootstrap_roles.py` if `deploy/.env`
changed.

## Health check

`database/.venv/Scripts/python database/ops/healthcheck.py` checks the three APIs, the
proxy for each app, the database, the audit chain, a backup newer than 26 h and a passed
restore check newer than 8 days. It exits non-zero on any problem.

## Scheduling (Windows Task Scheduler)

Not registered yet. Commands, run once as the account that will run the jobs:

```bat
schtasks /Create /TN "BCS\Backup" /SC DAILY /ST 02:00 /TR "C:\xampp\htdocs\BCS\pdl145t\database\.venv\Scripts\python.exe C:\xampp\htdocs\BCS\pdl145t\database\ops\backup.py"
schtasks /Create /TN "BCS\RestoreCheck" /SC WEEKLY /D SUN /ST 03:00 /TR "C:\xampp\htdocs\BCS\pdl145t\database\.venv\Scripts\python.exe C:\xampp\htdocs\BCS\pdl145t\database\ops\restore_check.py"
schtasks /Create /TN "BCS\HealthCheck" /SC MINUTE /MO 15 /TR "C:\xampp\htdocs\BCS\pdl145t\database\.venv\Scripts\python.exe C:\xampp\htdocs\BCS\pdl145t\database\ops\healthcheck.py"
```

A failed health check only shows as the task's exit code; connect it to an alert
(e-mail, monitoring tool) on the server.

## Logs

| Component | Where | Rotation |
| --- | --- | --- |
| Proxy | `.run-logs/proxy/` | daily (`rotatelogs`) |
| Births API | `births/backend/logs/pdl145t.log` | 10 MB × 5 files (winston) |
| Python services | standard output | by the service manager in production |
| Audit | `audit.events` in the database | append-only, kept |

## Removed in this phase

- The legacy Node Statistics backend and its comparison script (the report stays in
  `docs/phase5-stats-parity.md`).
- Births: frozen Knex migrations and seeds, the SQLite and Excel utility scripts, the
  `sqlite3`, `xlsx` and `bcryptjs` packages, and the committed `dist` build.
- The SQLite database: archived read-only in `../_backups/pdl145t-2026-12-05/` (checksums
  unchanged, `README-ARCHIVE.txt`) and removed from `births/backend/data`. The Phase 3
  SQLite rollback no longer applies; restore from a PostgreSQL backup instead.

## Certificate QR code

Certificates now carry a QR code (top right) encoding
`BCS-PDL145T|v1|CERT:<id>|NUM:<number>|CHILD:<system id>|BORN:<date>`, also stored in
`birth_certificates.qr_code_data`. It identifies the record; it is **not signed**, and
there is no online verification page yet. Its legal use still needs approval by the
civil registry, as the PDF service notes.

## Before going live

- [ ] Real domain names and a certificate from a trusted authority; `BCS_DOMAIN`,
      `BCS_HTTPS_PORT=443`, `BCS_CERT_FILE`, `BCS_CERT_KEY`; redirect port 80 to HTTPS.
- [ ] Run the APIs and the proxy as services that restart on failure and at boot
      (Windows: NSSM or similar; Linux: systemd).
- [ ] Firewall: only 443 (and 80 for the redirect) open; PostgreSQL and the APIs stay local.
- [ ] Register the scheduled tasks; copy backups to encrypted off-machine storage.
- [ ] A current Apache release on the production server (XAMPP here has 2.4.48).
- [ ] Map tiles come from OpenStreetMap over the internet; offline sites need another
      tile source.
