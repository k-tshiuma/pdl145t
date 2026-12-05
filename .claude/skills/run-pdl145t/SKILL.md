---
name: run-pdl145t
description: Start, run, launch, stop, log into, and screenshot the PDL-145T apps — births (birth registration, Vite+Express/TS) and statistics (demographic dashboard, Vite+Express/JS). Use when asked to run either or both apps, check a change in the browser, or take a screenshot of their UI.
---

PDL-145T is two React/Vite web apps, each with its own Express backend. Both backends use the same SQLite database. Start all four processes with `start.sh`. Then drive them with `driver.mjs`, which logs into each frontend in headless Edge and saves screenshots. This was verified on Windows 10 with Git Bash and Node 24.

All paths below are relative to the repo root `pdl145t/`. `S=.claude/skills/run-pdl145t`.

| app | frontend | backend API | code |
|---|---|---|---|
| births | http://localhost:5173 (proxies `/api` → 3001) | http://localhost:3001 | `births/frontend`, `births/backend` (TS, nodemon) |
| statistics | http://localhost:5174 | http://localhost:3002 | `statistics/frontend`, `statistics/backend` (JS) |

Both backends use `births/backend/data/pdl145t.db`. Statistics opens it **read-only**.

## Setup (once)

```bash
S=.claude/skills/run-pdl145t
(cd $S && npm install --no-audit --no-fund)   # playwright-core for the driver; uses installed Edge/Chrome, no browser download
```

`start.sh` runs `npm install` in each of the four app folders that has no `node_modules`. The first install took about 7 minutes.

## Run (agent path)

```bash
bash $S/start.sh          # starts all 4 in background, polls until every port answers
node $S/driver.mjs        # logs into both apps; or: node $S/driver.mjs births|statistics
bash $S/stop.sh           # kills listeners on 3001/3002/5173/5174
```

- **Driver output:** the driver prints `births: login OK -> http://localhost:5173/` and does the same for statistics. It exits with code 1 if a login fails, and it prints any browser console errors.
- **Screenshots:** they go to `.run-logs/shots/<app>-login.png` and `<app>-after-login.png`. Open the after-login images to check the result. Births should show "Tableau De Bord", and statistics should show "Tableau de bord de surveillance démographique nationale" with population numbers.
- **Logs:** they go to `.run-logs/{births,stats}-{backend,frontend}.log`. `.run-logs/` is gitignored.
- **Driver settings:** you can override `PDL_USER`, `PDL_PASS`, `SHOT_DIR`, and `BROWSER_CHANNEL` (`msedge` by default, or `chrome`).
- **Seeded users:** the password for every seeded user is `Test1234!`. The users are `admin.national.test`, `agent.test`, `sage.femme.test`, `superviseur.test`, and `auditeur.test` (see `births/backend/src/database/seeds/05_test_users.ts`).

API-only smoke check (no browser):

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"username":"admin.national.test","password":"Test1234!"}' http://localhost:3001/api/auth/login   # {"success":true,"data":{"accessToken":...
curl -s -X POST -H 'Content-Type: application/json' -d '{"username":"admin.national.test","password":"Test1234!"}' http://localhost:3002/api/auth/login   # {"token":...
```

## Test

Neither app has tests yet. `npx jest` in `births/backend` fails with `Directory ...births\backend\tests in the roots[0] option was not found`. `npx vitest run` in `births/frontend` reports `No test files found`. Use the driver to check changes.

## Gotchas

- **Both backends default to port 3001.** The births frontend's Vite proxy is fixed to 3001, so births keeps that port. Statistics runs with `PORT=3002`. Its frontend reads `VITE_API_URL` (see `statistics/frontend/src/services/api.ts`, which falls back to `http://localhost:3001/api`). `start.sh` passes `http://localhost:3002/api`. If you run statistics on its own with `npm run dev`, it calls 3001, which is the births backend.
- **Port ownership is fixed.** `start.sh` uses `--strictPort`, so a leftover Vite process makes startup fail instead of quietly moving to 5175. Run `stop.sh` first. Killing the `npm` or `nohup` wrapper does not free the port, so `stop.sh` kills the process found by `netstat` with `taskkill /T`.
- **The births backend sends `/api/health` to a 404.** Smoke-test with `/api/auth/login` instead.
- **The statistics map is always empty.** `statistics/frontend/public/rdc_provinces.geojson` isn't in the repo. The console logs `GeoJSON non trouvé ... Unexpected token '<'` and the map panel shows "Fichier GeoJSON manquant". This is expected and not a launch failure.
- **The births dashboard counters showed 0 in this check.** The dashboard and its `/api/*` calls still loaded. Statistics showed real data (population 45) from the same database.

## Troubleshooting

- **`timed out waiting for ports`:** look at the end of `.run-logs/*.log`. Usually a port is already in use, so run `stop.sh` and try again.
