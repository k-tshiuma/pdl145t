"""Load a roster CSV of clinics and staff (format of make_placeholder_roster.py) into the database.

The whole file is checked before anything is written: every territory or city must exist, every
clinic must have exactly 1 doctor, 2 nurses, 2 maids and 1 civil registrar, and usernames, national IDs
and service numbers must be unique. Then everything is written in one transaction: all or nothing.

Running it again is safe. Clinics are matched by code and staff by username: existing rows are
updated, new ones created. Civil registrars are assigned to the clinic's territory or city, the
others to the clinic. Every change is recorded in the audit log.

Territory clinics are named "<territory> <number>". City clinics (hospitals) keep their own name.
The optional column `commune` places a clinic in one of its area's communes or secteurs.

New accounts get a one-time password (changed at first sign-in), written to --credentials.
That file is the only copy: hand it out securely, then delete it. For a development database,
--test-password gives every new account the same password with no forced change instead.

Usage (from admin/backend):
  .venv/Scripts/python scripts/load_roster.py ROSTER.csv --credentials PATH.csv
  .venv/Scripts/python scripts/load_roster.py ROSTER.csv --test-password 'Test1234!'
  add --check to validate the file without writing anything.
"""
import argparse
import csv
import os
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import text  # noqa: E402

from app import audit, passwords, security  # noqa: E402
from app.db import engine  # noqa: E402

PER_CLINIC = {"DOCTOR": 1, "NURSE": 2, "MAID": 2, "CIVIL_REGISTRAR": 1}
REQUIRED = ["territory_id", "clinic_number", "clinic_name", "clinic_code", "category",
            "first_name", "last_name", "national_id", "service_number", "username"]
PROFILE = ["first_name", "last_name", "post_name", "national_id", "service_number", "phone",
           "employment_start_date"]
ACTOR = "roster-import"


def read_roster(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        for k, v in r.items():
            r[k] = (v or "").strip() or None
    return rows


def validate(conn, rows):
    """Returns a list of problems; empty means the file can be loaded."""
    errors = []
    if not rows:
        return ["the file has no rows"]
    missing = [c for c in REQUIRED if c not in rows[0]]
    if missing:
        return [f"missing columns: {', '.join(missing)}"]

    areas = {r.id: r for r in conn.execute(text("SELECT id, name, kind FROM clinics.areas"))}
    communes = {(a, n) for a, n in conn.execute(text("SELECT area_id, name FROM clinics.communes_sectors"))}
    clinics = defaultdict(list)
    for line, r in enumerate(rows, start=2):
        where = f"line {line}"
        for c in REQUIRED:
            if not r[c]:
                errors.append(f"{where}: {c} is empty")
        if r["category"] not in PER_CLINIC:
            errors.append(f"{where}: unknown category {r['category']!r}")
        area = areas.get(r["territory_id"])
        if area is None:
            errors.append(f"{where}: unknown territory {r['territory_id']!r}")
        elif area.kind == "TERRITORY" and r["clinic_name"] and r["clinic_number"] and r["clinic_name"] != f"{area.name} {r['clinic_number']}":
            errors.append(f"{where}: clinic name {r['clinic_name']!r} should be {area.name + ' ' + r['clinic_number']!r}")
        if r.get("commune") and (r["territory_id"], r["commune"]) not in communes:
            errors.append(f"{where}: no commune or secteur {r['commune']!r} in {r['territory_id']!r}")
        if r["employment_start_date"]:
            try:
                date.fromisoformat(r["employment_start_date"])
            except ValueError:
                errors.append(f"{where}: employment_start_date must be YYYY-MM-DD")
        clinics[r["clinic_code"]].append((line, r))

    for code, members in clinics.items():
        first = members[0][1]
        for line, r in members[1:]:
            if (r["clinic_name"], r["territory_id"], r.get("commune")) != (first["clinic_name"], first["territory_id"], first.get("commune")):
                errors.append(f"line {line}: clinic {code} has a different name or territory than on line {members[0][0]}")
        counts = Counter(r["category"] for _, r in members)
        if counts != Counter(PER_CLINIC):
            have = ", ".join(f"{counts.get(c, 0)} {c}" for c in PER_CLINIC)
            errors.append(f"clinic {code} ({first['clinic_name']}): has {have}; expected 1 DOCTOR, 2 NURSE, 2 MAID, 1 CIVIL_REGISTRAR")

    for column in ("username", "national_id", "service_number"):
        values = Counter((r[column] or "").lower() for r in rows if r[column])
        for value, n in values.items():
            if n > 1:
                errors.append(f"{column} {value!r} appears {n} times")

    # Identifiers already held by someone else in the database (matched by username).
    for column in ("national_id", "service_number"):
        taken = {(v or "").lower(): u for v, u in conn.execute(
            text(f"SELECT {column}, lower(username) FROM personnel.staff WHERE {column} IS NOT NULL"))}
        for r in rows:
            owner = taken.get((r[column] or "").lower())
            if owner and owner != (r["username"] or "").lower():
                errors.append(f"{column} {r[column]!r} already belongs to the account {owner!r}")
    return errors


def load(conn, rows, test_password):
    created_clinics = updated_clinics = 0
    clinic_ids = {}
    for code in dict.fromkeys(r["clinic_code"] for r in rows):
        r = next(x for x in rows if x["clinic_code"] == code)
        commune_id = r.get("commune") and conn.execute(text(
            "SELECT id FROM clinics.communes_sectors WHERE area_id = :a AND name = :n"),
            {"a": r["territory_id"], "n": r["commune"]}).scalar_one()
        values = {"name": r["clinic_name"], "code": code, "area_id": r["territory_id"],
                  "commune_sector_id": str(commune_id) if commune_id else None}
        existing = conn.execute(text("SELECT id, name, area_id, commune_sector_id FROM clinics.clinics "
                                     "WHERE code = :code"), {"code": code}).first()
        if existing is None:
            clinic_id = conn.execute(text("INSERT INTO clinics.clinics (name, code, area_id, commune_sector_id) "
                                          "VALUES (:name, :code, :area_id, :commune_sector_id) RETURNING id"),
                                     values).scalar_one()
            audit.record(conn, "CLINIC_CREATED", username=ACTOR, entity_type="clinic", entity_id=str(clinic_id),
                         details={**values, "via": "load_roster.py"})
            created_clinics += 1
        else:
            clinic_id = existing.id
            old_commune = str(existing.commune_sector_id) if existing.commune_sector_id else None
            if not r.get("commune"):  # no commune in the file: keep what the Administration app set
                values["commune_sector_id"] = old_commune
            if (existing.name, existing.area_id, old_commune) != (values["name"], values["area_id"],
                                                                  values["commune_sector_id"]):
                conn.execute(text("UPDATE clinics.clinics SET name = :name, area_id = :area_id, "
                                  "commune_sector_id = :commune_sector_id, updated_at = now() WHERE id = :id"),
                             {**values, "id": clinic_id})
                audit.record(conn, "CLINIC_UPDATED", username=ACTOR, entity_type="clinic", entity_id=str(clinic_id),
                             old={"name": existing.name, "area_id": existing.area_id, "commune_sector_id": old_commune},
                             details={**values, "via": "load_roster.py"})
                updated_clinics += 1
        clinic_ids[code] = clinic_id

    existing_staff = {u: i for u, i in conn.execute(text("SELECT lower(username), id FROM personnel.staff"))}
    new_rows = [r for r in rows if r["username"].lower() not in existing_staff]

    # Argon2 is deliberately slow (~0.1 s per hash); hash the new accounts in parallel.
    secrets_by_user = {r["username"]: test_password or passwords.one_time_password() for r in new_rows}
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        hashes = dict(zip(secrets_by_user, pool.map(security.password_hasher.hash, secrets_by_user.values())))

    created_staff = updated_staff = reassigned = 0
    credentials = []
    for r in rows:
        target_clinic = None if r["category"] == "CIVIL_REGISTRAR" else clinic_ids[r["clinic_code"]]
        target_area = r["territory_id"] if r["category"] == "CIVIL_REGISTRAR" else None
        profile = {f: r.get(f) for f in PROFILE}
        staff_id = existing_staff.get(r["username"].lower())
        if staff_id is None:
            staff_id = conn.execute(text(f"""
                INSERT INTO personnel.staff ({', '.join(PROFILE)}, category, username, password_hash, must_change_password)
                VALUES ({', '.join(':' + f for f in PROFILE)}, :category, :username, :hash, :must_change)
                RETURNING id
            """), {**profile, "category": r["category"], "username": r["username"],
                   "hash": hashes[r["username"]], "must_change": test_password is None}).scalar_one()
            conn.execute(text("INSERT INTO personnel.staff_assignments (staff_id, clinic_id, area_id) VALUES (:s, :c, :a)"),
                         {"s": staff_id, "c": target_clinic, "a": target_area})
            audit.record(conn, "STAFF_CREATED", username=ACTOR, entity_type="staff", entity_id=str(staff_id),
                         details={**profile, "category": r["category"], "username": r["username"],
                                  "clinic_code": r["clinic_code"], "via": "load_roster.py"})
            created_staff += 1
            credentials.append({"username": r["username"], "one_time_password": secrets_by_user[r["username"]],
                                "category": r["category"], "first_name": r["first_name"], "last_name": r["last_name"],
                                "clinic_name": r["clinic_name"], "territory": r.get("territory")})
            continue

        old = conn.execute(text(f"SELECT {', '.join(PROFILE)}, category FROM personnel.staff WHERE id = :id"),
                           {"id": staff_id}).mappings().one()
        if old["category"] != r["category"]:
            raise SystemExit(f"{r['username']} is a {old['category']} in the database but a {r['category']} in the file; "
                             "change the category in the Administration app first")
        changed = {f: profile[f] for f in PROFILE if str(old[f] or "") != str(profile[f] or "")}
        if changed:
            conn.execute(text(f"UPDATE personnel.staff SET {', '.join(f'{f} = :{f}' for f in changed)}, updated_at = now() "
                              "WHERE id = :id"), {**changed, "id": staff_id})
            audit.record(conn, "STAFF_UPDATED", username=ACTOR, entity_type="staff", entity_id=str(staff_id),
                         old={f: old[f] for f in changed}, details={**changed, "via": "load_roster.py"})
            updated_staff += 1
        current = conn.execute(text("SELECT id, clinic_id, area_id FROM personnel.staff_assignments "
                                    "WHERE staff_id = :id AND ends_on IS NULL"), {"id": staff_id}).first()
        if current is None or (str(current.clinic_id or ""), current.area_id) != (str(target_clinic or ""), target_area):
            if current is not None:
                conn.execute(text("UPDATE personnel.staff_assignments SET ends_on = current_date WHERE id = :id"),
                             {"id": current.id})
            conn.execute(text("INSERT INTO personnel.staff_assignments (staff_id, clinic_id, area_id) VALUES (:s, :c, :a)"),
                         {"s": staff_id, "c": target_clinic, "a": target_area})
            audit.record(conn, "STAFF_REASSIGNED", username=ACTOR, entity_type="staff", entity_id=str(staff_id),
                         details={"clinic_id": str(target_clinic) if target_clinic else None, "area_id": target_area,
                                  "via": "load_roster.py"})
            reassigned += 1

    print(f"clinics: {created_clinics} created, {updated_clinics} updated, "
          f"{len(clinic_ids) - created_clinics - updated_clinics} unchanged")
    print(f"staff: {created_staff} created, {updated_staff} updated, {reassigned} reassigned, "
          f"{len(rows) - created_staff - updated_staff} unchanged")
    return credentials


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("roster")
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--credentials", help="CSV to write the one-time passwords of new accounts to (must not exist)")
    group.add_argument("--test-password", help="development only: this password for every new account, no forced change")
    ap.add_argument("--check", action="store_true", help="validate the file and stop")
    args = ap.parse_args()

    rows = read_roster(args.roster)
    with engine.begin() as conn:
        errors = validate(conn, rows)
        if errors:
            for e in errors[:50]:
                print("  " + e)
            more = f" (first 50 shown)" if len(errors) > 50 else ""
            sys.exit(f"{len(errors)} problem(s) in {args.roster}{more}; nothing was written")
        print(f"{args.roster}: {len(rows)} rows, {len({r['clinic_code'] for r in rows})} clinics, valid")
        if args.check:
            return
        if not args.credentials and not args.test_password:
            sys.exit("give --credentials PATH (one-time passwords) or --test-password (development)")
        if args.credentials and Path(args.credentials).exists():
            sys.exit(f"{args.credentials} already exists; choose a new file so no passwords are lost")
        credentials = load(conn, rows, args.test_password)
        # Written before the commit: if the file cannot be written, no account is created.
        if args.credentials and credentials:
            out = Path(args.credentials)
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("w", newline="", encoding="utf-8-sig") as f:
                writer = csv.DictWriter(f, fieldnames=list(credentials[0]))
                writer.writeheader()
                writer.writerows(credentials)
            print(f"one-time passwords of {len(credentials)} new accounts -> {out} (only copy; delete after hand-out)")


if __name__ == "__main__":
    main()
