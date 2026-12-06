"""Nightly backup of BCS: database, roles and certificate PDFs, with a checksum manifest.

Each run writes one folder, BCS_BACKUP_DIR/YYYY-MM-DD_HHMMSS/, containing:
  bcs.dump           pg_dump of the bcs database (custom format, compressed)
  globals.sql        roles and memberships (pg_dumpall --globals-only); needed to restore
                     grants on a new server. Contains password hashes: keep it private.
  certificates.zip   births/backend/data/certificates
  SHA256SUMS         checksums of the three files

Retention: the 14 most recent backups, plus the first backup of each of the last 12 months.
The backup folder holds personal data: keep it on an encrypted disk with restricted access.

Usage (from the repository root):
  database/.venv/Scripts/python database/ops/backup.py
Settings (deploy/.env): BCS_BACKUP_DIR (default ../_backups/bcs next to the repository),
BCS_PG_CONTAINER (default bcs-postgres), BCS_BACKUP_COPY_CMD (optional: a command run after
each backup to copy it off the machine; the backup folder is passed as its last argument,
and the job exits with an error if the copy fails).
"""
import hashlib
import os
import shlex
import shutil
import subprocess
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402,F401  (loads deploy/.env)

BACKUP_DIR = Path(os.environ.get("BCS_BACKUP_DIR", ROOT.parent / "_backups" / "bcs"))
CONTAINER = os.environ.get("BCS_PG_CONTAINER", "bcs-postgres")
CERTIFICATES = ROOT / "births" / "backend" / "data" / "certificates"
KEEP_RECENT, KEEP_MONTHLY = 14, 12


def run_to_file(cmd, path):
    with open(path, "wb") as out:
        subprocess.run(cmd, stdout=out, check=True)
    if path.stat().st_size == 0:
        raise RuntimeError(f"{path.name} is empty")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def prune():
    """Keep the newest KEEP_RECENT backups and the oldest backup of each of the last KEEP_MONTHLY months."""
    runs = sorted((p for p in BACKUP_DIR.iterdir() if p.is_dir() and (p / "SHA256SUMS").exists()), reverse=True)
    keep = set(runs[:KEEP_RECENT])
    monthly = {}
    for p in sorted(runs):
        monthly.setdefault(p.name[:7], p)
    keep |= set(sorted(monthly.values(), reverse=True)[:KEEP_MONTHLY])
    for p in runs:
        if p not in keep:
            shutil.rmtree(p)
            print(f"pruned {p.name}")


def main():
    folder = BACKUP_DIR / datetime.now().strftime("%Y-%m-%d_%H%M%S")
    tmp = folder.with_name(folder.name + ".partial")
    tmp.mkdir(parents=True)
    try:
        # The container's local connections need no password; nothing secret is passed on the command line.
        run_to_file(["docker", "exec", CONTAINER, "pg_dump", "-U", "bcs_owner", "-d", "bcs", "-Fc"], tmp / "bcs.dump")
        run_to_file(["docker", "exec", CONTAINER, "pg_dumpall", "-U", "bcs_owner", "--globals-only"], tmp / "globals.sql")
        with zipfile.ZipFile(tmp / "certificates.zip", "w", zipfile.ZIP_DEFLATED) as z:
            for pdf in sorted(CERTIFICATES.glob("*.pdf")) if CERTIFICATES.exists() else []:
                z.write(pdf, pdf.name)
        files = ["bcs.dump", "globals.sql", "certificates.zip"]
        (tmp / "SHA256SUMS").write_text("".join(f"{sha256(tmp / f)}  {f}\n" for f in files), encoding="utf-8")
        tmp.rename(folder)  # only complete backups get a final name
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    sizes = ", ".join(f"{f} {(folder / f).stat().st_size / 1e6:.2f} MB" for f in ("bcs.dump", "globals.sql", "certificates.zip"))
    print(f"backup written: {folder} ({sizes})")
    prune()
    copy_cmd = os.environ.get("BCS_BACKUP_COPY_CMD", "").strip()
    if copy_cmd:
        # Run through the system shell (the command comes from deploy/.env, owned by root);
        # the folder is quoted for that shell.
        arg = subprocess.list2cmdline([str(folder)]) if os.name == "nt" else shlex.quote(str(folder))
        done = subprocess.run(f"{copy_cmd} {arg}", shell=True)
        if done.returncode:
            sys.exit(f"off-machine copy failed (exit {done.returncode}): {copy_cmd}")
        print(f"copied off the machine: {copy_cmd}")


if __name__ == "__main__":
    main()
