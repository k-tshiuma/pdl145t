---
name: run-pdl145t
description: Start, run, launch, stop, log into, and screenshot the PDL-145T apps — births (birth registration, Vite+Express/TS) and statistics (demographic dashboard, Vite+Express/JS). Use when asked to run either or both apps, check a change in the browser, or take a screenshot of their UI.
---

PDL-145T has three React/Vite web apps: births (Express backend), statistics (Python backend) and admin (Python backend, which also serves the shared login). All data is in PostgreSQL (Docker). Start everything with `start.sh`. Then drive them with `driver.mjs`, which logs into each frontend in headless Edge and saves screenshots. This was verified on Windows 10 with Git Bash and Node 24.

All paths below are relative to the repo root `pdl145t/`. `S=.claude/skills/run-pdl145t`.

| app | frontend | backend API | code |
|---|---|---|---|
| births | http://localhost:5173 (proxies `/api/auth` → 3003, `/api` → 3001) | http://localhost:3001 | `births/frontend`, `births/backend` (TS, nodemon) |
| admin | http://localhost:5175 (proxies `/api` → 3003) | http://localhost:3003 (`/api/auth/*`, `/api/admin/*`) | `admin/frontend`, `admin/backend` (Python, FastAPI) |
| statistics | http://localhost:5174 (proxies `/api/auth` → 3003, `/api` → 3002) | http://localhost:3002 | `statistics/frontend`, `statistics/backend` (Python, FastAPI) |

All services use PostgreSQL (`deploy/docker-compose.yml`; Docker Desktop must be running). Statistics reads only the de-identified views. First-time database and Python setup: `database/README.md`, `docs/phase5-statistics.md`. The old Node statistics backend is kept in `statistics/backend-node-legacy` (reads the SQLite file) only for the parity check.

## Setup (once)

```bash
S=.claude/skills/run-pdl145t
(cd $S && npm install --no-audit --no-fund)   # playwright-core for the driver; uses installed Edge/Chrome, no browser download
```

`start.sh` runs `npm install` in each of the four app folders that has no `node_modules`. The first install took about 7 minutes.

## Run (agent path)

```bash
bash $S/start.sh          # starts PostgreSQL + all 6 services in background, polls until every port answers
node $S/driver.mjs        # logs into all three apps; or: node $S/driver.mjs births|statistics|admin
bash $S/stop.sh           # kills listeners on 3001/3002/3003/5173/5174/5175 (PostgreSQL keeps running)
```

- **Driver output:** the driver prints `births: login OK -> http://localhost:5173/` and does the same for statistics. It exits with code 1 if a login fails, and it prints any browser console errors.
- **Screenshots:** they go to `.run-logs/shots/<app>-login.png` and `<app>-after-login.png`. Open the after-login images to check the result. Births should show "Tableau De Bord", and statistics should show "Tableau de bord de surveillance démographique nationale" with population numbers.
- **Logs:** they go to `.run-logs/{births,stats}-{backend,frontend}.log` and `.run-logs/auth.log`. `.run-logs/` is gitignored.
- **Driver settings:** you can override `PDL_USER`, `PDL_PASS`, `SHOT_DIR`, and `BROWSER_CHANNEL` (`msedge` by default, or `chrome`).
- **Users (dev database):** the password for every account is `Test1234!`. Clinic staff come from the placeholder roster (`docs/roster-import.md`): 725 clinics "<Territoire> 1..5", usernames `med.<territoire><n>` (doctor), `inf1`/`inf2.` (nurses), `aide1`/`aide2.` (maids), `oec.` (civil registrar, attached to the territoire), e.g. `inf1.moanda1`. Admins: `admin.national.test` (super admin), `superviseur.test`, `auditeur.test`. **Births accepts clinic staff only**, so log into births as `inf1.moanda1`; admins get 403 there. The older e2e tests expect the `agent.test` data set: `database/etl/migrate_sqlite.py --reset` recreates it (and wipes the roster; reload it afterwards).

API-only smoke check (no browser):

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"username":"inf1.moanda1","password":"Test1234!"}' http://localhost:3003/api/auth/login   # {"success":true,"data":{"accessToken":...
curl -s -X POST -H 'Content-Type: application/json' -d '{"username":"admin.national.test","password":"Test1234!"}' http://localhost:3002/api/auth/login   # {"token":...
```

## HTTPS proxy (production-like)

Build the three frontends (`npm run build` in each), then `bash deploy/proxy/start_proxy.sh`: a separate Apache instance from XAMPP's binaries on 8443 (XAMPP's own Apache on 80/443 is not touched). Open `https://births.bcs.localhost:8443`, `https://stats.bcs.localhost:8443`, `https://admin.bcs.localhost:8443` (self-signed certificate from `deploy/proxy/make_dev_cert.py`). Stop with `deploy/proxy/stop_proxy.sh`. Browser check: `node tests/e2e/phase6_proxy.mjs`. Runbook: `docs/phase6-operations.md`.

## Test

- Login and admin API: `cd admin/backend && .venv/Scripts/python -m pytest -q` (needs PostgreSQL).
- Admin UI in a browser (all services running): `node tests/e2e/phase4_admin_ui.mjs`; screenshots in `.run-logs/shots/phase4-*.png`. Log into the admin UI as `admin.national.test`.
- Births end to end (all services running): `admin/backend/.venv/Scripts/python tests/e2e/phase3_smoke.py`. Run `database/etl/migrate_sqlite.py --reset` first for a clean data set. Logins are rate-limited to 10 per 15 minutes per IP; start the login service with `LOGIN_RATE_LIMIT="1000 per minute"` for repeated runs.
- Offline registration (Phase 7): `admin/backend/.venv/Scripts/python tests/e2e/phase7_sync.py` (API), and in a browser `node tests/e2e/phase7_offline.mjs` against the production build served by `npx vite preview --port 4173` in `births/frontend` (the service worker does not run under the dev server). See `docs/phase7-offline.md`.
- The Births backend and frontend have no unit tests (`npx jest` finds no `tests` folder). Use the driver to check UI changes.

## Gotchas

- **Ports are fixed:** births API 3001, statistics API 3002, login + admin API 3003. Each frontend's Vite proxy sends `/api` to its own backend (and `/api/auth` to 3003), so the frontends need no `VITE_API_URL`; same-origin requests are required for the refresh cookie.
- **Statistics loads its data after login.** The driver's after-login screenshot can show "Province (0)" if it is taken before the API answers; wait a few seconds before judging the page.
- **Port ownership is fixed.** `start.sh` uses `--strictPort`, so a leftover Vite process makes startup fail instead of quietly moving to 5175. Run `stop.sh` first. Killing the `npm` or `nohup` wrapper does not free the port, so `stop.sh` kills the process found by `netstat` with `taskkill /T`.
- **Health checks:** births and the login service answer on `/health` (not `/api/health`).
- **Refresh cookie over http:** the refresh cookie is `Secure`. Chrome, Edge and Firefox send it to `http://localhost`; Safari does not. For an http setup elsewhere, set `REFRESH_COOKIE_SECURE=false` in `admin/backend/.env`.
- **The statistics map is always empty.** `statistics/frontend/public/rdc_provinces.geojson` isn't in the repo. The console logs `GeoJSON non trouvé ... Unexpected token '<'` and the map panel shows "Fichier GeoJSON manquant". This is expected and not a launch failure.
- **The births dashboard shows this month's figures for the user's own clinic.** It reads 0 until a birth is registered in the current month.

## Troubleshooting

- **`timed out waiting for ports`:** look at the end of `.run-logs/*.log`. Usually a port is already in use, so run `stop.sh` and try again.
