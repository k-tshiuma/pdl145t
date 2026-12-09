"""Delete all clinics, staff and family records (births, parents, certificates...), keeping the rest.

Kept: geography (provinces, territories, cities...), administrator accounts and the audit log.
Used to clear test data before loading a roster. There is no undo: take a backup first
(database/ops/backup.py). Certificate PDFs on disk are not touched.

Usage (from the repository root):
  database/.venv/Scripts/python database/etl/wipe_operational_data.py          # show what would go
  database/.venv/Scripts/python database/etl/wipe_operational_data.py --yes    # delete
"""
import argparse
import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bcs_db  # noqa: E402

FIXED = ["personnel.staff_assignments", "personnel.staff", "clinics.clinics"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--yes", action="store_true", help="really delete")
    args = ap.parse_args()

    with psycopg.connect(bcs_db.conninfo()) as conn:
        family = [f"family.{t}" for (t,) in conn.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'family' ORDER BY tablename")]
        tables = family + FIXED
        for t in tables:
            print(f"  {t:36} {conn.execute(f'SELECT count(*) FROM {t}').fetchone()[0]:>7} rows")
        sessions = conn.execute("SELECT count(*) FROM admin.refresh_tokens WHERE account_type = 'STAFF'").fetchone()[0]
        print(f"  {'admin.refresh_tokens (staff only)':36} {sessions:>7} rows")
        if not args.yes:
            print("nothing deleted; rerun with --yes")
            return
        conn.execute(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY")
        conn.execute("DELETE FROM admin.refresh_tokens WHERE account_type = 'STAFF'")
        conn.execute("""
            INSERT INTO audit.events (service, actor_type, actor_username, action, result)
            VALUES ('admin', 'SYSTEM', 'wipe_operational_data.py', 'OPERATIONAL_DATA_WIPED', 'SUCCESS')
        """)
    print("deleted")


if __name__ == "__main__":
    main()
