"""Health check for a running BCS installation; exits non-zero if anything is wrong.

Checks: the three APIs, the reverse proxy, the database, the age of the latest backup
(< 26 h), the latest restore check (passed, < 8 days) and the audit hash chain.
Meant for a scheduled task or a monitoring system; prints one line per check.

Usage (from the repository root):
  database/.venv/Scripts/python database/ops/healthcheck.py
Settings: BCS_HTTPS_PORT (default 8443), BCS_DOMAIN (default bcs.localhost).
"""
import os
import sys
import warnings
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from backup import BACKUP_DIR, bcs_db  # noqa: E402

PORT = os.environ.get("BCS_HTTPS_PORT", "8443")
DOMAIN = os.environ.get("BCS_DOMAIN", "bcs.localhost")
results = []


def check(name, fn):
    try:
        detail = fn()
        results.append(True)
        print(f"OK    {name}" + (f"  ({detail})" if detail else ""))
    except Exception as e:  # noqa: BLE001 - report every failure, keep checking
        results.append(False)
        print(f"FAIL  {name}  ({str(e).splitlines()[0][:160]})")


def api(port):
    def probe():
        httpx.get(f"http://127.0.0.1:{port}/health", timeout=5).raise_for_status()
    return probe


def proxy(app):
    def probe():
        # Connect to this machine and ask for the app's host name (no DNS needed).
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            r = httpx.get(f"https://127.0.0.1:{PORT}/", headers={"Host": f"{app}.{DOMAIN}"}, verify=False, timeout=5)
        r.raise_for_status()
        if "<div id=\"root\">" not in r.text:
            raise RuntimeError("unexpected page")
    return probe


def database():
    with psycopg.connect(bcs_db.conninfo("bcs_admin"), connect_timeout=5) as conn:
        conn.execute("SELECT 1")


def audit_chain():
    with psycopg.connect(bcs_db.conninfo("bcs_admin"), connect_timeout=5) as conn:
        broken = conn.execute("SELECT audit.verify_chain()").fetchone()[0]
    if broken is not None:
        raise RuntimeError(f"chain broken at event {broken}")


def latest_backup():
    runs = sorted(p for p in BACKUP_DIR.iterdir() if p.is_dir() and (p / "SHA256SUMS").exists())
    if not runs:
        raise RuntimeError(f"no backup in {BACKUP_DIR}")
    age = datetime.now() - datetime.strptime(runs[-1].name, "%Y-%m-%d_%H%M%S")
    if age > timedelta(hours=26):
        raise RuntimeError(f"latest backup {runs[-1].name} is {age.days}d {age.seconds // 3600}h old")
    return runs[-1].name


def latest_restore_check():
    log = BACKUP_DIR / "restore-checks.log"
    lines = [l for l in log.read_text(encoding="utf-8").splitlines() if l.strip()] if log.exists() else []
    if not lines:
        raise RuntimeError("no restore check recorded")
    when, backup, outcome, _ = lines[-1].split("  ")
    if outcome != "OK":
        raise RuntimeError(f"last restore check failed ({backup})")
    if datetime.now() - datetime.fromisoformat(when) > timedelta(days=8):
        raise RuntimeError(f"last restore check is older than 8 days ({when})")
    return f"{backup} on {when[:10]}"


def main():
    check("Births API", api(3001))
    check("Statistics API", api(3002))
    check("Login and Administration API", api(3003))
    for app in ("births", "stats", "admin"):
        check(f"proxy https://{app}.{DOMAIN}:{PORT}", proxy(app))
    check("database", database)
    check("audit hash chain", audit_chain)
    check("latest backup < 26 h", latest_backup)
    check("latest restore check passed", latest_restore_check)
    failed = results.count(False)
    print(f"\n{'healthy' if not failed else f'{failed} problem(s)'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
