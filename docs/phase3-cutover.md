# Phase 3 — Births on PostgreSQL with central login

Births now stores its data in PostgreSQL (`family` schema) and accepts only tokens
issued by the login service in `admin/backend` (decision 0002). Births no longer has
its own login.

## What runs

| Service | Port | Code |
| --- | --- | --- |
| PostgreSQL 16 | 5432 | `deploy/docker-compose.yml` |
| Login service (FastAPI) | 3003 | `admin/backend` — `/api/auth/login`, `/refresh`, `/logout`, `/me` |
| Births API (Express) | 3001 | `births/backend` |
| Births UI (Vite) | 5173 | `births/frontend` — proxies `/api/auth` → 3003 and `/api` → 3001 |

`.claude/skills/run-pdl145t/start.sh` starts all of them.

## First-time setup

1. Database and migration: follow `database/README.md` (Docker, `alembic upgrade head`,
   `bootstrap_roles.py`, `migrate_sqlite.py`).
2. Login service:
   ```sh
   cd admin/backend
   python -m venv .venv && .venv/Scripts/python -m pip install -r requirements.txt
   .venv/Scripts/python scripts/generate_keys.py      # writes deploy/keys/ (git-ignored)
   ```
3. Births: copy `births/backend/.env.example` to `.env`, set `DATABASE_URL` with
   `BCS_BIRTHS_PASSWORD` from `deploy/.env`, then `npm install` in `births/backend`.

## Behaviour changes

- **Login:** access tokens are RS256, valid 15 minutes. The refresh token is an HttpOnly
  cookie scoped to `/api/auth`, rotated on every use, and expires 8 hours after login.
  Reusing an old refresh token ends every session of that account.
- **Who can use Births:** clinic staff only (DOCTOR, NURSE, MAID). Admins, auditors and
  civil registrars get 403 until their tools arrive (Phase 4 and later).
- **Maids** can create and edit drafts but cannot confirm a birth or download a certificate.
- **Clinic isolation:** the clinic always comes from the token. Lists, the dashboard and
  every birth record are limited to the user's clinic; another clinic's record returns 404.
- **Audit:** events go to `audit.events` with the acting user and the request's outcome.
  Before, Births logged these requests without the user.

## Verification (2026-12-05)

- Login service: 14/14 tests (`cd admin/backend && .venv/Scripts/python -m pytest -q`).
- End to end through the Vite proxy: 26/26 (`tests/e2e/phase3_smoke.py`): registration,
  PDF, maid limits, clinic isolation, refresh rotation, logout, audit.
- Migration verification still 54/54 after a reset (`database/etl/verify.py`).
- Browser: `agent.test` logs into the Births UI and reaches the dashboard.

## Rollback

> **No longer applicable since Phase 6:** the SQLite database is retired and archived
> read-only. Recover from a PostgreSQL backup instead (`docs/phase6-operations.md`).

The SQLite file `births/backend/data/pdl145t.db` was never modified, so rolling back
restores the system as it was before Phase 3:

1. Stop the services (`.claude/skills/run-pdl145t/stop.sh`).
2. `git checkout` the last commit before Phase 3 (the merge of PR #6) in `births/`.
3. Restore `births/backend/.env` from `C:\xampp\htdocs\BCS\_backups\pdl145t-2026-12-05\births-backend.env`
   and set new `JWT_SECRET` / `JWT_REFRESH_SECRET` values.
4. `npm install` in `births/backend`, then start Births as before.

Births and parents registered in PostgreSQL after the cutover are **not** copied back.
No export script was written because all current data is test data; one is needed
before a cutover with real data.

## Known gaps

- Statistics still reads the SQLite file, so it does not show births registered in
  PostgreSQL until it moves to Python in Phase 5.
- The Births UI still shows the confirm step to maids; the API refuses it with 403 and
  the UI shows the error message.
- Parent search is national (any clinic can find any parent), as before. This is
  needed to avoid duplicate parents, but it should be reviewed with the data-protection rules.
- The Knex migrations, seeds and Excel import scripts in `births/backend` still target
  SQLite and are frozen; the schema is now managed by `database/alembic`.
