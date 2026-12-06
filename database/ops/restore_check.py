"""Prove the latest backup can be restored: load it into a brand-new PostgreSQL container.

Steps: verify the checksums, start a throwaway postgres:16 container, apply globals.sql
(roles), create the database, pg_restore the dump, then check the schema version, row
counts, grants and the audit hash chain. The container is removed afterwards. Appends a
line to BCS_BACKUP_DIR/restore-checks.log and exits non-zero on any failure.

Usage (from the repository root):
  database/.venv/Scripts/python database/ops/restore_check.py [--backup FOLDER]
"""
import argparse
import hashlib
import secrets
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from backup import BACKUP_DIR, sha256  # noqa: E402

NAME = "bcs-restore-check"
TABLES = ["clinics.provinces", "clinics.areas", "clinics.clinics", "admin.admins", "personnel.staff",
          "family.parents", "family.children", "family.births", "family.birth_certificates", "audit.events"]


def docker(*args, input_bytes=None, check=True):
    return subprocess.run(["docker", *args], input=input_bytes, capture_output=True, check=check)


def psql(sql, db="bcs"):
    out = docker("exec", NAME, "psql", "-U", "postgres", "-d", db, "-tAc", sql).stdout.decode().strip()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--backup", type=Path, help="backup folder (default: the most recent)")
    args = ap.parse_args()
    backups = [p for p in BACKUP_DIR.iterdir() if p.is_dir() and (p / "SHA256SUMS").exists()] if BACKUP_DIR.exists() else []
    if not args.backup and not backups:
        sys.exit(f"no backup in {BACKUP_DIR} yet: run backup.py first")
    folder = args.backup or max(backups)
    started, checks = time.time(), []

    def check(name, ok, detail=""):
        checks.append(ok)
        print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f" ({detail})" if detail else ""))

    for line in (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ", 1)
        check(f"checksum {name}", sha256(folder / name) == digest)

    docker("rm", "-f", NAME, check=False)
    docker("run", "-d", "--name", NAME, "-e", f"POSTGRES_PASSWORD={secrets.token_urlsafe(16)}", "postgres:16")
    try:
        for _ in range(60):
            if docker("exec", NAME, "pg_isready", "-U", "postgres", check=False).returncode == 0:
                break
            time.sleep(1)
        time.sleep(2)  # the image restarts the server once after initialisation
        for _ in range(30):
            if docker("exec", NAME, "pg_isready", "-U", "postgres", check=False).returncode == 0:
                break
            time.sleep(1)
        docker("exec", "-i", NAME, "psql", "-q", "-U", "postgres", "-d", "postgres",
               input_bytes=(folder / "globals.sql").read_bytes(), check=False)
        docker("exec", NAME, "createdb", "-U", "postgres", "-O", "bcs_owner", "bcs")
        restore = docker("exec", "-i", NAME, "pg_restore", "-U", "postgres", "-d", "bcs", "--exit-on-error",
                         input_bytes=(folder / "bcs.dump").read_bytes(), check=False)
        check("pg_restore", restore.returncode == 0, restore.stderr.decode().strip()[:200])

        check("schema version", psql("SELECT version_num FROM public.alembic_version") != "",
              psql("SELECT version_num FROM public.alembic_version"))
        counts = {t: int(psql(f"SELECT count(*) FROM {t}") or -1) for t in TABLES}
        check("tables restored", all(n >= 0 for n in counts.values()),
              ", ".join(f"{t.split('.')[1]} {n}" for t, n in counts.items()))
        check("reference data present", counts["clinics.provinces"] == 26 and counts["clinics.areas"] >= 179)
        check("audit chain intact", psql("SELECT audit.verify_chain() IS NULL") == "t")
        check("service roles and grants restored",
              psql("SELECT has_table_privilege('bcs_births_svc', 'family.births', 'INSERT') "
                   "AND NOT has_table_privilege('bcs_stats_svc', 'family.parents', 'SELECT')") == "t")
    finally:
        docker("rm", "-f", NAME, check=False)

    ok = all(checks)
    seconds = round(time.time() - started)
    line = f"{datetime.now().isoformat(timespec='seconds')}  {folder.name}  {'OK' if ok else 'FAILED'}  {seconds}s\n"
    with open(BACKUP_DIR / "restore-checks.log", "a", encoding="utf-8") as log:
        log.write(line)
    print(f"\n{'restore OK' if ok else 'RESTORE FAILED'}: {folder.name} in {seconds}s")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
