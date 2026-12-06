"""Load the reference geography into a new, empty database: 26 provinces, their territories
and cities, with the OCHA p-codes for the territory map. No clinics, staff or families.

For a production server, after `alembic upgrade head` and `bootstrap_roles.py`. Does nothing
if provinces are already loaded, so it is safe to rerun. Clinics are then created in the
Administration app.

Usage (from the repository root):
  database/.venv/bin/python database/seed_reference.py
"""
import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bcs_db  # noqa: E402
from etl.migrate_sqlite import load_geography  # noqa: E402


def main():
    with psycopg.connect(bcs_db.conninfo()) as conn:
        cur = conn.cursor()
        if cur.execute("SELECT count(*) FROM clinics.provinces").fetchone()[0]:
            print("reference geography already loaded; nothing to do")
            return
        counts = load_geography(cur)
    print(f"loaded {counts['clinics.provinces']} provinces and {counts['clinics.areas']} territories and cities")


if __name__ == "__main__":
    main()
