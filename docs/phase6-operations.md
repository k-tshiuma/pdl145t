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

Registered on this machine (2026-12-06) by `deploy/scheduled/register_tasks.ps1`, in the
Task Scheduler folder `\BCS\`, for the signed-in user (Docker Desktop also needs a
signed-in user):

| Task | When | Job |
| --- | --- | --- |
| `\BCS\Backup` | daily 02:00 | `database/ops/backup.py` |
| `\BCS\RestoreCheck` | Sundays 03:00 | `database/ops/restore_check.py` |
| `\BCS\HealthCheck` | every 15 minutes | `database/ops/healthcheck.py` |

- Each task runs `wscript run_hidden.vbs <job>` → `run_job.cmd <job>`: no console window
  appears, each run is appended to `.run-logs/ops/<job>.log` with its exit code, and the
  exit code is the task's "Last Run Result" (0 = OK).
- Runs missed while the PC was off or asleep start as soon as possible; a second copy never
  starts while one is running; jobs are stopped after 1 h (health check: 15 min).
- Run one now: `Start-ScheduledTask -TaskPath '\BCS\' -TaskName Backup`. Status:
  `Get-ScheduledTask -TaskPath '\BCS\' | Get-ScheduledTaskInfo`.
- Re-run the script to update the tasks; `register_tasks.ps1 -Remove` deletes them.
- On a server, register them for a service account with "run whether the user is signed in
  or not", once PostgreSQL and the APIs run as services.
- The health check fails whenever the APIs or the proxy are not running, as on a
  development PC between sessions.

A failed job sends an e-mail, then one more when it works again
(`database/ops/alert.py`, called by `run_job.cmd`; settings `BCS_ALERT_EMAIL` and
`BCS_SMTP_*` in `deploy/.env`, see `docs/golive-linux.md`). Every alert is also written to
`.run-logs/ops/alerts.log`.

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

## Certificate QR code and public verification

The QR code (top right) and the last line of every certificate hold a link to
`VERIFY_BASE_URL/<certificate id>` (`births/backend/.env`), e.g.
`https://births.<domain>/verifier/3f2a…`. The link opens a **public page, no sign-in
needed**, that says whether the certificate is authentic, cancelled or not found, with what
is needed to compare against the paper: the child's names, sex, date of birth, system ID,
certificate number, health centre, issue date and legal status (pre-registration or
validated by the civil registrar).

- Never shown: parents' names, national IDs, addresses.
- API: `GET /api/public/certificates/:id` (Births). Certificate IDs are random UUIDs;
  lookups are limited to 30 per minute per address (`VERIFY_RATE_LIMIT`) and every lookup,
  found or not, is audited (`CERTIFICATE_VERIFIED`).
- `/verifier` without an ID lets someone type the code printed at the bottom of the certificate.
- Certificates generated before this change keep their old QR code (plain text, no link).
- Tests: `tests/e2e/certificate_verify.py` (16/16, including the scanned link opened in a
  browser through the HTTPS proxy).
- The QR code proves which record a paper belongs to, not that the paper is unaltered: the
  verifier must compare the details shown with the document.

## Before going live

Production will run on an Ubuntu 24.04 LTS server; the procedure is in
`docs/golive-linux.md` (scripts in `deploy/linux/`).

- [x] Services that restart on failure and at boot: systemd units (`install.sh`).
- [x] Firewall: only SSH, 80 and 443 (`ufw`, `install.sh`); PostgreSQL and the APIs listen
      on 127.0.0.1 only.
- [x] Scheduled backup, restore check and health check: systemd timers (`install.sh`).
- [x] A current Apache: Ubuntu's Apache with automatic security updates.
- [x] `VERIFY_BASE_URL` derived from the domain by `install.sh`.
- [x] First super administrator without test data: `seed_reference.py` and
      `create_super_admin.py`.
- [ ] Choose the domain; point `births.`, `stats.` and `admin.<domain>` to the server.
- [ ] Run `enable_letsencrypt.sh` once DNS answers (free certificate, automatic renewal).
- [ ] Choose the off-machine backup destination and set `BCS_BACKUP_COPY_CMD`.
- [x] Alerts by e-mail on failed jobs (`alert.py`); for now to the project owner's address
      (set in the git-ignored settings, not in the repository).
- [ ] Gmail app password for the sending account (`BCS_SMTP_USER`, `BCS_SMTP_PASSWORD`).
- [x] Local test server until there is a domain (`docs/local-server.md`).
- [ ] Map tiles come from OpenStreetMap over the internet (kept, decided 2026-12-06).
