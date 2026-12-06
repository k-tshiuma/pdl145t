# Local test server

Until there is a domain and a real server, the three modules run on this PC exactly as they
will in production: the Linux installation (`deploy/linux/install.sh`) inside an Ubuntu 24.04
container, with the same services, timers, Apache, firewall, backups and alerts.

| App | Address |
| --- | --- |
| Births | https://births.bcs.localhost:9443 |
| Statistics | https://stats.bcs.localhost:9443 |
| Administration | https://admin.bcs.localhost:9443 |

Browsers send `*.bcs.localhost` to this PC by themselves; nothing to configure. The
certificate is the development one in `deploy/proxy/certs` (shared with the Windows proxy).

## Commands (Git Bash, from the repository root)

| What | Command |
| --- | --- |
| Create it, or upgrade it to the current commit | `deploy/local-server/server.sh up` |
| Same, with uncommitted changes | `deploy/local-server/server.sh up --dirty` |
| First super administrator | `deploy/local-server/server.sh super-admin <username> <first name> <last name>` |
| Health, services, next jobs | `deploy/local-server/server.sh status` |
| Stop / start | `deploy/local-server/server.sh stop` / `start` |
| Copy its backups to `../_backups/bcs-local` | `deploy/local-server/server.sh backups` |
| Logs of a service | `deploy/local-server/server.sh logs bcs-births` |
| Shell on the server | `deploy/local-server/server.sh shell` |
| Delete it (backups volume kept) | `deploy/local-server/server.sh destroy` |

The first `up` takes about 15 minutes; an upgrade a few. The server starts with Docker
Desktop and keeps its data across restarts. It starts empty (reference geography only):
create clinics and staff in the Administration app.

## Trusting the certificate (once)

Browsers warn about the development certificate until Windows trusts it, and **offline
mode (service worker) only works with a trusted certificate**. In PowerShell:

```powershell
Import-Certificate -FilePath deploy\proxy\certs\bcs-dev.crt -CertStoreLocation Cert:\CurrentUser\Root
```

Windows asks for confirmation. It trusts that one certificate, for this Windows user only;
undo it in `certmgr.msc` (Trusted Root Certification Authorities).

## Backups

Daily at 02:00 and checked by a restore every Sunday, as on a server, kept in the Docker
volume `bcs-local-backups`. `server.sh backups` copies them to `../_backups/bcs-local`.
No off-machine copy: this is a test environment.

## Alerts by e-mail

A failed backup, restore check or health check (and an API that keeps crashing) sends an
e-mail, then one more when it works again; reminders every 6 hours while it keeps failing.

1. `cp deploy/local-server/local.env.example deploy/local-server/local.env` (git-ignored;
   already created here with the recipient).
2. Fill in the Gmail account that sends (`BCS_SMTP_USER`) and an **app password** for it
   (`BCS_SMTP_PASSWORD`): https://myaccount.google.com/apppasswords, which needs 2-step
   verification on that account. Never the normal Gmail password.
3. `deploy/local-server/server.sh settings` applies it and sends a test e-mail.

The health check runs every 15 minutes: stopping the server stops the alerts too; a
service down while it runs triggers one.
