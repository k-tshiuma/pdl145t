"""Phase 2: copy the Births SQLite database into the PostgreSQL schemas.

The SQLite file is never modified: it is copied to a temporary folder and read from
there, and its checksum is compared before and after. Everything is loaded in ONE
transaction, so a failure leaves PostgreSQL unchanged.

Usage (from the repository root):
    database/.venv/Scripts/python database/etl/migrate_sqlite.py [--sqlite PATH] [--reset]

The default source is the read-only archive ../_backups/pdl145t-2026-12-05/pdl145t.db.

--reset drops and recreates the schemas first (alembic downgrade/upgrade), for rehearsals.
"""
import argparse
import csv
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

DATABASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DATABASE_DIR))
import bcs_db  # noqa: E402
import bootstrap_roles  # noqa: E402

ROOT = DATABASE_DIR.parent
# The SQLite database was retired in Phase 6; its read-only archive is the usual source.
DEFAULT_SQLITE = ROOT.parent / "_backups" / "pdl145t-2026-12-05" / "pdl145t.db"
REF = Path(__file__).resolve().parent / "reference"

# Decision 0001: current role -> (target table, new role/category).
ROLE_MAP = {
    "ADMIN_NATIONAL": ("admin", "SUPER_ADMIN"),
    "ADMIN_PROVINCIAL": ("admin", "ADMIN"),
    "SUPERVISEUR_ZONE": ("admin", "ADMIN"),
    "AUDITEUR": ("admin", "AUDITOR"),
    "AGENT_SANTE": ("staff", "NURSE"),
    "SAGE_FEMME": ("staff", "NURSE"),
    "OFFICIER_ETAT_CIVIL": ("staff", "CIVIL_REGISTRAR"),
}


# ── Value converters (SQLite text/int -> PostgreSQL types) ────────────────────
def blank(v):
    return None if v is None or (isinstance(v, str) and not v.strip()) else v


def required(v):
    if blank(v) is None:
        raise ValueError("required value is empty")
    return v


def as_uuid(v):
    return None if blank(v) is None else str(uuid.UUID(v))


def utc_ts(v):
    """ISO timestamps from Node ('...Z') or SQLite CURRENT_TIMESTAMP (UTC, no zone)."""
    if blank(v) is None:
        return None
    dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def local_ts(v):
    """Clinic-local wall-clock time, stored without a time zone."""
    return None if blank(v) is None else datetime.fromisoformat(v).replace(tzinfo=None)


def as_date(v):
    return None if blank(v) is None else date.fromisoformat(v)


def as_bool(v):
    return None if v is None else bool(int(v))


def as_int(v):
    return None if v is None else int(v)


def as_float(v):
    return None if v is None else float(v)


def as_json(v):
    if blank(v) is None:
        return None
    try:
        return json.loads(v)
    except json.JSONDecodeError:
        return {"raw": v}


T, R, U, TS, LTS, D, B, I, F, J = blank, required, as_uuid, utc_ts, local_ts, as_date, as_bool, as_int, as_float, as_json
STAFF_REF = "staff_ref"   # a users.id that must map to a personnel.staff row
AREA_REF = "area_ref"     # an old territory id, remapped to clinics.areas

# family table -> [(column, converter)]; column names are unchanged from SQLite.
FAMILY = {
    "parents": [
        ("id", U), ("nin", T), ("first_names", R), ("last_name", R), ("post_names", T), ("birth_date", D),
        ("gender", T), ("civil_status", T), ("email", T), ("phone", T), ("profession", T),
        ("address_avenue", T), ("address_number", T), ("address_quarter_village", T),
        ("address_commune_sector", T), ("address_territory", T), ("address_city", T), ("address_province", T),
        ("village_quarter_id", U), ("commune_sector_id", U), ("territory_id", AREA_REF), ("province_id", U),
        ("created_by", STAFF_REF), ("updated_by", STAFF_REF), ("sync_status", R), ("local_id", T),
        ("created_at", TS), ("updated_at", TS),
    ],
    "children": [
        ("id", U), ("system_id", T), ("first_names", R), ("last_name", R), ("post_names", T),
        ("birth_datetime", LTS), ("birth_place", T), ("gender", T), ("birth_type", R), ("birth_order", I),
        ("father_id", U), ("mother_id", U), ("father_unknown", B), ("mother_unknown", B),
        ("father_unknown_reason", T), ("mother_unknown_reason", T), ("created_by", STAFF_REF),
        ("updated_by", STAFF_REF), ("sync_status", R), ("local_id", T), ("created_at", TS), ("updated_at", TS),
    ],
    "births": [
        ("id", U), ("child_id", U), ("health_center_id", U), ("registered_by", STAFF_REF), ("status", R),
        ("validated_by", STAFF_REF), ("validated_at", TS), ("cancellation_reason", T), ("draft_data", J),
        ("created_at", TS), ("updated_at", TS),
    ],
    "clinical_examinations": [
        ("id", U), ("birth_id", U), ("apgar_1min", I), ("apgar_5min", I), ("apgar_notes", T),
        ("physical_exam_done", B), ("physical_exam_datetime", LTS), ("physical_exam_professional", T),
        ("physical_exam_results", T), ("physical_exam_notes", T), ("blood_group", T), ("blood_rhesus", T),
        ("blood_status", R), ("pulse_oximetry_done", B), ("pulse_oximetry_value", F), ("pulse_oximetry_notes", T),
        ("created_by", STAFF_REF), ("updated_by", STAFF_REF), ("created_at", TS), ("updated_at", TS),
    ],
    "screenings": [
        ("id", U), ("birth_id", U), ("type", R), ("done", B), ("screening_datetime", LTS), ("method", T),
        ("result", T), ("value", F), ("unit", T), ("notes", T), ("professional", T),
        ("created_by", STAFF_REF), ("created_at", TS),
    ],
    "vaccines": [
        ("id", U), ("birth_id", U), ("vaccine_type", R), ("administered", B), ("administered_at", LTS),
        ("professional", T), ("health_center_id", U), ("batch_number", T), ("notes", T),
        ("non_administration_reason", T), ("created_by", STAFF_REF), ("created_at", TS),
    ],
    "care": [
        ("id", U), ("birth_id", U), ("care_type", R), ("administered", B), ("administered_at", LTS),
        ("product", T), ("notes", T), ("non_administration_reason", T), ("created_by", STAFF_REF),
        ("created_at", TS),
    ],
    "birth_certificates": [
        ("id", U), ("birth_id", U), ("certificate_number", T), ("pdf_path", T), ("pdf_hash", T),
        ("qr_code_data", T), ("status", R), ("legal_status", R), ("issued_by", STAFF_REF), ("issued_at", TS),
        ("validated_by", STAFF_REF), ("validated_at", TS), ("rejection_reason", T), ("notes", T),
        ("created_at", TS), ("updated_at", TS),
    ],
}


def read_csv(name):
    with open(REF / name, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def area_map():
    """Old territory id -> clinics.areas id, from transform_geo.py's mapping files."""
    mapping = {}
    for row in read_csv("clinic_territory_map.csv") + read_csv("user_territory_map.csv"):
        if row["old_territory_id"]:
            mapping[row["old_territory_id"]] = row["territory_id"]
    return mapping


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def convert_row(table, row, staff_ids, areas):
    """Apply the FAMILY converters to one SQLite row; returns a dict of PostgreSQL values."""
    out = {}
    for col, conv in FAMILY[table]:
        v = row[col]
        try:
            if conv == STAFF_REF:
                if blank(v) is not None and v not in staff_ids:
                    raise ValueError(f"user {v} is not a staff account")
                out[col] = as_uuid(v)
            elif conv == AREA_REF:
                if blank(v) is not None and v not in areas:
                    raise ValueError(f"territory {v} has no mapping")
                out[col] = areas.get(v) if blank(v) is not None else None
            else:
                out[col] = conv(v)
        except Exception as e:  # noqa: BLE001 - re-raised with context
            raise ValueError(f"{table}.{col} (id {row['id']}): {e}") from e
        if isinstance(out[col], (dict, list)):
            out[col] = Jsonb(out[col])
    return out


def insert(cur, table, row):
    cols = list(row)
    cur.execute(
        f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})",
        [row[c] for c in cols],
    )


# Provinces on UTC+1 (former Kinshasa, Bas-Congo, Bandundu, Équateur); the rest are UTC+2.
# Same list as migration 0006, which set the zone on databases loaded before it.
WEST_PROVINCES = {"KIN", "KOC", "KWA", "KWI", "MAI", "EQU", "MON", "NUB", "SUB", "TSU"}


def load_geography(cur):
    """Provinces, territories and cities from etl/reference/ (also used for a new server)."""
    provinces = read_csv("provinces.csv")
    for p in provinces:
        zone = "Africa/Kinshasa" if p["code"] in WEST_PROVINCES else "Africa/Lubumbashi"
        insert(cur, "clinics.provinces", {"id": p["id"], "name": p["name"], "code": p["code"], "timezone": zone})
    for t in read_csv("territories.csv"):
        kind = "CITY" if t["id"] == "ks01c1" else "TERRITORY"  # Kinshasa is a city-province
        insert(cur, "clinics.areas", {"id": t["id"], "name": t["name"], "kind": kind, "province_id": t["province_id"]})
    by_name = {p["name"]: p["id"] for p in provinces}
    for c in read_csv("cities.csv"):
        insert(cur, "clinics.areas", {"id": c["id"], "name": c["name"], "kind": "CITY", "province_id": by_name[c["province_name"]]})
    # OCHA p-codes for the territory map (built by build_territory_map.py; decision 0003).
    if (REF / "area_pcodes.csv").exists():
        for row in read_csv("area_pcodes.csv"):
            cur.execute("UPDATE clinics.areas SET pcode = %s WHERE id = %s", (row["pcode"], row["area_id"]))
    return {"clinics.provinces": len(provinces),
            "clinics.areas": cur.execute("SELECT count(*) FROM clinics.areas").fetchone()[0]}


def reset_schemas():
    ini = str(DATABASE_DIR / "alembic.ini")
    for args in (["downgrade", "base"], ["upgrade", "head"]):
        subprocess.run([sys.executable, "-m", "alembic", "-c", ini, *args], check=True, cwd=DATABASE_DIR)
    bootstrap_roles.main()


def migrate(src, pg):
    counts = {}
    cur = pg.cursor()
    if cur.execute("SELECT count(*) FROM clinics.provinces").fetchone()[0]:
        raise SystemExit("target schemas already hold data; rerun with --reset for a rehearsal")

    counts.update(load_geography(cur))

    areas = area_map()

    # Clinics
    for hc in src.execute("SELECT * FROM health_centers"):
        insert(cur, "clinics.clinics", {
            "id": as_uuid(hc["id"]), "name": required(hc["name"]), "code": blank(hc["code"]),
            "area_id": areas[hc["territory_id"]], "address": blank(hc["address"]), "phone": blank(hc["phone"]),
            "director_name": blank(hc["director_name"]),
            "status": "ACTIVE" if as_bool(hc["is_active"]) else "INACTIVE",
            "created_at": utc_ts(hc["created_at"]), "updated_at": utc_ts(hc["updated_at"]),
        })
    counts["clinics.clinics"] = src.execute("SELECT count(*) FROM health_centers").fetchone()[0]

    # Accounts: admins first, then staff with their assignment.
    users = src.execute("SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id").fetchall()
    staff_ids, admin_ids = set(), set()
    for u in sorted(users, key=lambda u: ROLE_MAP[u["role_name"]][0]):
        kind, role = ROLE_MAP[u["role_name"]]
        common = {
            "id": as_uuid(u["id"]), "first_name": u["first_name"] or u["username"], "last_name": u["last_name"] or "",
            "email": blank(u["email"]), "username": required(u["username"]), "password_hash": required(u["password_hash"]),
            "status": "ACTIVE" if as_bool(u["is_active"]) else "INACTIVE",
            "failed_login_attempts": as_int(u["failed_login_attempts"]), "locked_until": utc_ts(u["locked_until"]),
            "last_login": utc_ts(u["last_login"]), "must_change_password": False,
            "created_at": utc_ts(u["created_at"]), "updated_at": utc_ts(u["updated_at"]),
        }
        if kind == "admin":
            scope_area = areas.get(u["territory_id"]) if u["role_name"] == "SUPERVISEUR_ZONE" else None
            scope_province = as_uuid(u["province_id"]) if u["role_name"] == "ADMIN_PROVINCIAL" else None
            insert(cur, "admin.admins", {**common, "role": role, "scope_area_id": scope_area, "scope_province_id": scope_province})
            admin_ids.add(u["id"])
        else:
            insert(cur, "personnel.staff", {**common, "category": role})
            if role == "CIVIL_REGISTRAR":
                assignment = {"area_id": areas[u["territory_id"]]}
            elif u["health_center_id"]:
                assignment = {"clinic_id": as_uuid(u["health_center_id"])}
            else:
                raise ValueError(f"staff user {u['username']} has no clinic")
            insert(cur, "personnel.staff_assignments", {"staff_id": as_uuid(u["id"]), **assignment,
                                                         "starts_on": utc_ts(u["created_at"]).date()})
            staff_ids.add(u["id"])
    counts["admin.admins"], counts["personnel.staff"] = len(admin_ids), len(staff_ids)

    # Family (parents before children before births and their dependants)
    for table in FAMILY:
        rows = src.execute(f"SELECT * FROM {table}").fetchall()
        for row in rows:
            insert(cur, f"family.{table}", convert_row(table, row, staff_ids, areas))
        counts[f"family.{table}"] = len(rows)

    # Audit history, oldest first, so the hash chain follows time.
    logs = src.execute("SELECT * FROM audit_logs ORDER BY created_at, id").fetchall()
    for log in logs:
        uid = log["user_id"]
        actor = "ADMIN" if uid in admin_ids else "STAFF" if uid in staff_ids else "ANONYMOUS"
        old, new = as_json(log["old_values"]), as_json(log["new_values"])
        insert(cur, "audit.events", {
            "occurred_at": utc_ts(log["created_at"]), "service": "legacy", "actor_type": actor,
            "actor_id": as_uuid(uid), "actor_username": blank(log["username"]), "action": log["action"],
            "entity_type": blank(log["entity_type"]), "entity_id": blank(log["entity_id"]),
            "clinic_id": as_uuid(log["health_center_id"]), "result": log["result"] or "SUCCESS",
            "error_message": blank(log["error_message"]), "ip_address": blank(log["ip_address"]),
            "user_agent": blank(log["user_agent"]), "request_id": blank(log["request_id"]),
            "old_values": Jsonb(old) if old is not None else None, "new_values": Jsonb(new) if new is not None else None,
        })
    counts["audit.events"] = len(logs)
    return counts


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--sqlite", type=Path, default=DEFAULT_SQLITE)
    ap.add_argument("--reset", action="store_true", help="drop and recreate the schemas first")
    args = ap.parse_args()

    before = sha256(args.sqlite)
    if args.reset:
        reset_schemas()
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "source.db"
        shutil.copy2(args.sqlite, copy)
        src = sqlite3.connect(f"file:{copy.as_posix()}?mode=ro", uri=True)
        src.row_factory = sqlite3.Row
        try:
            with psycopg.connect(bcs_db.conninfo()) as pg:  # commits on success, rolls back on error
                counts = migrate(src, pg)
        finally:
            src.close()
    if sha256(args.sqlite) != before:
        raise SystemExit("source SQLite file changed during migration")

    for table, n in counts.items():
        print(f"{table:34} {n:>5}")
    print(f"source unchanged (sha256 {before[:16]}...)")


if __name__ == "__main__":
    main()
