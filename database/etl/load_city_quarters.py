"""Load communes and quartiers of a city from reference/city_quarters.csv into the address tables.

Fills clinics.communes_sectors (type 'commune') and clinics.villages_quarters, which the births
app offers when an address is entered. Rows are matched by name within their city and commune,
so running it again only adds what is missing; nothing is deleted or renamed.

Usage (from the repository root):
  database/.venv/Scripts/python database/etl/load_city_quarters.py          # show what would be added
  database/.venv/Scripts/python database/etl/load_city_quarters.py --yes    # add
"""
import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bcs_db  # noqa: E402

CSV = Path(__file__).resolve().parent / "reference" / "city_quarters.csv"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--csv", type=Path, default=CSV)
    ap.add_argument("--yes", action="store_true", help="really write to the database")
    args = ap.parse_args()

    wanted = defaultdict(lambda: defaultdict(list))  # area -> commune -> quartiers
    with args.csv.open(newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            wanted[r["area_id"]][r["commune"]].append(r["quartier"])

    with psycopg.connect(bcs_db.conninfo()) as conn:
        added_communes = added_quarters = 0
        for area_id, communes in wanted.items():
            area = conn.execute("SELECT name, kind FROM clinics.areas WHERE id = %s", [area_id]).fetchone()
            if not area:
                raise SystemExit(f"unknown area {area_id!r}")
            for commune, quarters in communes.items():
                row = conn.execute("SELECT id FROM clinics.communes_sectors WHERE area_id = %s AND name = %s",
                                   [area_id, commune]).fetchone()
                if row is None:
                    added_communes += 1
                    row = conn.execute("INSERT INTO clinics.communes_sectors (name, type, area_id) "
                                       "VALUES (%s, 'commune', %s) RETURNING id", [commune, area_id]).fetchone()
                have = {n for (n,) in conn.execute("SELECT name FROM clinics.villages_quarters "
                                                   "WHERE commune_sector_id = %s", [row[0]])}
                new = [q for q in quarters if q not in have]
                conn.cursor().executemany("INSERT INTO clinics.villages_quarters (name, commune_sector_id) "
                                          "VALUES (%s, %s)", [(q, row[0]) for q in new])
                added_quarters += len(new)
                print(f"  {area[0]} / {commune}: {len(quarters)} quartiers, {len(new)} new")
        print(f"{added_communes} communes and {added_quarters} quartiers to add")
        if not args.yes:
            conn.rollback()
            print("nothing written; rerun with --yes")
            return
        conn.execute("""INSERT INTO audit.events (service, actor_type, actor_username, action, entity_type, result,
                            new_values) VALUES ('admin', 'SYSTEM', 'load_city_quarters.py', 'ADDRESS_REFERENCE_LOADED',
                            'communes_sectors', 'SUCCESS', %s)""",
                     [json.dumps({"areas": list(wanted), "communes": added_communes, "quartiers": added_quarters})])
        print("written")


if __name__ == "__main__":
    main()
