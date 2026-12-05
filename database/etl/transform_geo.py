"""Phase 1: build the canonical DRC geography and the clinic/user territory mapping.

Reads the current SQLite database READ-ONLY and writes reference CSVs to
database/etl/reference/. Exits non-zero if any validation check fails.

Usage:
    python database/etl/transform_geo.py [path/to/pdl145t.db]
"""
import csv
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# Retired in Phase 6; the read-only archive is the default source.
DEFAULT_DB = ROOT.parent / "_backups" / "pdl145t-2026-12-05" / "pdl145t.db"
OUT_DIR = Path(__file__).resolve().parent / "reference"

# The seeded `provinces` table has the names of two pairs of provinces swapped
# relative to their IDs. The Excel-imported `province` and `territoire` tables
# agree with real geography (e.g. Buta, Aketi, Bondo are in Bas-Uele), so the
# names below are taken from them; accented spellings are kept from the seed.
PROVINCE_NAME_FIXES = {
    "Bas-Uélé": ("Tshopo", "TSH"),
    "Tshopo": ("Bas-Uélé", "BUE"),
    "Mongala": ("Nord-Ubangi", "NUB"),
    "Nord-Ubangi": ("Mongala", "MON"),
}

# Old territory IDs (from the missing `territories` table) -> canonical area ID
# (a territory from `territoire`, or a city from reference/cities.csv).
TERRITORY_ID_MAP = {
    "0f637e0e-2373-4689-8c41-2686573ac35c": ("ks01c1", "Kinshasa", "confirmed"),
    "7ec930ca-24a1-4fb5-9f42-2d941b2ff87a": ("v-bukavu", "Bukavu (city)", "confirmed"),
    "8928b257-5c6a-46ff-9ebb-39b2842f218f": ("v-lubumbashi", "Lubumbashi (city)", "confirmed"),
}


def write_csv(name, header, rows):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(OUT_DIR / name, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def main():
    db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DB
    conn = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
    errors = []

    # Provinces: seed IDs and spellings, corrected names and codes.
    provinces = []
    for pid, name, code in conn.execute("SELECT id, name, code FROM provinces ORDER BY name"):
        if name in PROVINCE_NAME_FIXES:
            name, code = PROVINCE_NAME_FIXES[name]
        provinces.append((pid, name, code))
    provinces.sort(key=lambda r: r[1])
    province_ids = {p[0] for p in provinces}

    # Cross-check against the Excel `province` table (ignoring accents, hyphens and spaces).
    def norm(s):
        table = str.maketrans("éèïë", "eeie", "- ")
        return s.lower().translate(table)

    excel = dict(conn.execute("SELECT province_id, province_name FROM province"))
    for pid, name, _ in provinces:
        if norm(excel.get(pid, "")) != norm(name):
            errors.append(f"province {pid}: corrected name '{name}' != Excel '{excel.get(pid)}'")

    territories = conn.execute(
        "SELECT territoire_id, territoire_name, province_id FROM territoire ORDER BY province_id, territoire_name"
    ).fetchall()
    for tid, tname, pid in territories:
        if pid not in province_ids:
            errors.append(f"territory {tid} ({tname}) has unknown province {pid}")
    territory_ids = {t[0] for t in territories}

    # Cities: resolve province names to IDs.
    province_by_name = {norm(p[1]): p[0] for p in provinces}
    cities = []
    with open(OUT_DIR / "cities.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            pid = province_by_name.get(norm(row["province_name"]))
            if pid is None:
                errors.append(f"city {row['name']}: unknown province '{row['province_name']}'")
            cities.append((row["id"], row["name"], pid))
    city_ids = {c[0] for c in cities}
    if city_ids & territory_ids:
        errors.append(f"city IDs collide with territory IDs: {city_ids & territory_ids}")
    territory_ids |= city_ids

    # Clinics and users: remap territory IDs.
    clinic_rows = []
    for cid, cname, old_tid in conn.execute("SELECT id, name, territory_id FROM health_centers ORDER BY name"):
        new_tid, label, status = TERRITORY_ID_MAP.get(old_tid, (None, None, "unmapped"))
        if new_tid not in territory_ids:
            errors.append(f"clinic {cid} ({cname}): territory {old_tid} not mapped")
        clinic_rows.append((cid, cname, old_tid, new_tid, label, status))

    user_rows = []
    for uid, uname, old_tid, pid in conn.execute("SELECT id, username, territory_id, province_id FROM users ORDER BY username"):
        new_tid = TERRITORY_ID_MAP[old_tid][0] if old_tid in TERRITORY_ID_MAP else None
        if old_tid and new_tid is None:
            errors.append(f"user {uname}: territory {old_tid} not mapped")
        if pid and pid not in province_ids:
            errors.append(f"user {uname}: unknown province {pid}")
        user_rows.append((uid, uname, old_tid, new_tid, pid))

    write_csv("provinces.csv", ["id", "name", "code"], provinces)
    write_csv("territories.csv", ["id", "name", "province_id"], territories)
    write_csv("clinic_territory_map.csv",
              ["clinic_id", "clinic_name", "old_territory_id", "territory_id", "territory_label", "status"], clinic_rows)
    write_csv("user_territory_map.csv",
              ["user_id", "username", "old_territory_id", "territory_id", "province_id"], user_rows)

    print(f"provinces: {len(provinces)}  territories: {len(territories)}  cities: {len(cities)}  "
          f"clinics: {len(clinic_rows)}  users: {len(user_rows)}")
    if len(provinces) != 26:
        errors.append(f"expected 26 provinces, got {len(provinces)}")
    if len(territories) != 146:
        errors.append(f"expected 146 territories, got {len(territories)}")
    for e in errors:
        print("FAIL:", e)
    print("OK" if not errors else f"{len(errors)} check(s) failed")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
