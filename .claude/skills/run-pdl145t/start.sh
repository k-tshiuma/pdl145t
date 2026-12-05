#!/usr/bin/env bash
# Start PostgreSQL (Docker), the login + admin service (3003), births (3001/5173), statistics (3002/5174)
# and the admin UI (5175) in the background and wait until all six ports serve.
# Run from the repo root (pdl145t/). Logs go to $LOG_DIR (default: ./.run-logs).
set -u
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
LOG_DIR=${LOG_DIR:-$ROOT/.run-logs}
mkdir -p "$LOG_DIR"
cd "$ROOT"

for d in births/backend births/frontend statistics/backend statistics/frontend admin/frontend; do
  [ -d "$d/node_modules" ] || { echo "installing $d ..."; (cd "$d" && npm install --no-audit --no-fund >"$LOG_DIR/install-${d//\//-}.log" 2>&1) || { echo "npm install failed in $d"; exit 1; }; }
done

# PostgreSQL (needs Docker Desktop running) and the central login service.
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d >"$LOG_DIR/postgres.log" 2>&1   || { echo "could not start PostgreSQL — is Docker Desktop running? see $LOG_DIR/postgres.log"; exit 1; }
[ -x admin/backend/.venv/Scripts/uvicorn ] || { echo "admin/backend/.venv missing — see database/README.md"; exit 1; }
(cd admin/backend       && nohup .venv/Scripts/uvicorn app.main:app --port 3003 >"$LOG_DIR/auth.log" 2>&1 &)
(cd births/backend      && nohup npm run dev                                   >"$LOG_DIR/births-backend.log"  2>&1 &)
(cd births/frontend     && nohup npx vite --port 5173 --strictPort             >"$LOG_DIR/births-frontend.log" 2>&1 &)
(cd admin/frontend      && nohup npx vite --port 5175 --strictPort             >"$LOG_DIR/admin-frontend.log"  2>&1 &)
(cd statistics/backend  && PORT=3002 nohup npm start                           >"$LOG_DIR/stats-backend.log"   2>&1 &)
(cd statistics/frontend && VITE_API_URL=http://localhost:3002/api \
                           nohup npx vite --port 5174 --strictPort             >"$LOG_DIR/stats-frontend.log"  2>&1 &)

for i in $(seq 1 60); do
  up=0
  for p in 3001 3002 3003 5173 5174 5175; do curl -s -o /dev/null -m 2 "http://localhost:$p/" && up=$((up+1)); done
  [ "$up" = 6 ] && { echo "all up: births http://localhost:5173 (api 3001) | admin http://localhost:5175 (api 3003) | statistics http://localhost:5174 (api 3002)"; exit 0; }
  sleep 2
done
echo "timed out waiting for ports; see $LOG_DIR/*.log"; tail -n 5 "$LOG_DIR"/*.log; exit 1
