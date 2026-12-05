"""Phase 2: verify a PostgreSQL load against the source SQLite database.

Checks row counts, every migrated value, accounts and password hashes, certificate
PDF hashes, the audit hash chain, each service role's access, and the database-level
business rules. Writes a Markdown report to database/etl/reports/ and exits non-zero
if any check fails.

Usage (from the repository root):
    database/.venv/Scripts/python database/etl/verify.py [--sqlite PATH] [--test-password PW]
"""
import argparse
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

import bcrypt
import psycopg
from psycopg.rows import dict_row

ETL_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ETL_DIR))
import migrate_sqlite as m  # noqa: E402

bcs_db = m.bcs_db
REPORTS = ETL_DIR / "reports"
BIRTHS_BACKEND = m.ROOT / "births" / "backend"


class Report:
    def __init__(self):
        self.rows = []

    def check(self, section, name, ok, detail=""):
        self.rows.append((section, name, bool(ok), detail))
        return ok

    @property
    def failed(self):
        return [r for r in self.rows if not r[2]]


def normalise(v):
    """Make SQLite-converted and PostgreSQL-fetched values comparable."""
    if hasattr(v, "obj"):  # psycopg Jsonb wrapper
        v = v.obj
    if v is not None and type(v).__name__ == "UUID":
        v = str(v)
    return v


def check_counts(r, src, pg):
    expect = {f"family.{t}": f"SELECT count(*) FROM {t}" for t in m.FAMILY}
    expect["clinics.clinics"] = "SELECT count(*) FROM health_centers"
    expect["audit.events"] = "SELECT count(*) FROM audit_logs"
    for target, q in expect.items():
        a, b = src.execute(q).fetchone()[0], pg.execute(f"SELECT count(*) AS n FROM {target}").fetchone()["n"]
        r.check("Row counts", target, a == b, f"SQLite {a}, PostgreSQL {b}")
    users = src.execute("SELECT count(*) FROM users").fetchone()[0]
    accounts = pg.execute("SELECT (SELECT count(*) FROM admin.admins) + (SELECT count(*) FROM personnel.staff) AS n").fetchone()["n"]
    r.check("Row counts", "users → admins + staff", users == accounts, f"SQLite {users}, PostgreSQL {accounts}")
    if (m.REF / "area_pcodes.csv").exists():
        without = pg.execute("SELECT count(*) AS n FROM clinics.areas WHERE kind = 'TERRITORY' AND pcode IS NULL").fetchone()["n"]
        r.check("Row counts", "every territory has an OCHA p-code", without == 0, f"{without} without")
    for target, n in (("clinics.provinces", 26), ("clinics.areas", 146 + len(m.read_csv("cities.csv")))):
        got = pg.execute(f"SELECT count(*) AS n FROM {target}").fetchone()["n"]
        r.check("Row counts", target, got == n, f"expected {n}, got {got}")


def check_values(r, src, pg):
    staff = {str(x["id"]) for x in pg.execute("SELECT id FROM personnel.staff")}
    areas = m.area_map()
    for table, spec in m.FAMILY.items():
        cols = [c for c, _ in spec]
        mismatches = []
        for row in src.execute(f"SELECT * FROM {table}"):
            want = {k: normalise(v) for k, v in m.convert_row(table, row, staff, areas).items()}
            got = pg.execute(f"SELECT {', '.join(cols)} FROM family.{table} WHERE id = %s", (row["id"],)).fetchone()
            if got is None:
                mismatches.append(f"{row['id']}: missing")
                continue
            diff = [c for c in cols if normalise(got[c]) != want[c]]
            if diff:
                mismatches.append(f"{row['id']}: {', '.join(diff)}")
        r.check("Values", f"family.{table}: every column of every row", not mismatches, "; ".join(mismatches[:5]))


def check_accounts(r, src, pg, test_password):
    rows = src.execute("SELECT u.id, u.username, u.password_hash, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id")
    for u in rows:
        kind, role = m.ROLE_MAP[u["role"]]
        if kind == "admin":
            got = pg.execute("SELECT username, password_hash, role AS r FROM admin.admins WHERE id = %s", (u["id"],)).fetchone()
        else:
            got = pg.execute("SELECT username, password_hash, category AS r FROM personnel.staff WHERE id = %s", (u["id"],)).fetchone()
        ok = got is not None and got["username"] == u["username"] and got["password_hash"] == u["password_hash"] and got["r"] == role
        detail = f"{u['role']} → {kind}.{role}"
        if ok and test_password:
            ok = bcrypt.checkpw(test_password.encode(), got["password_hash"].encode())
            detail += ", test password accepted" if ok else ", test password REJECTED"
        r.check("Accounts", u["username"], ok, detail)
    open_assignments = pg.execute(
        "SELECT count(*) AS n FROM personnel.staff s WHERE NOT EXISTS "
        "(SELECT 1 FROM personnel.staff_assignments a WHERE a.staff_id = s.id AND a.ends_on IS NULL)").fetchone()["n"]
    r.check("Accounts", "every staff member has a current assignment", open_assignments == 0, f"{open_assignments} without")


def check_pdfs(r, pg):
    for c in pg.execute("SELECT id, pdf_path, pdf_hash FROM family.birth_certificates WHERE pdf_path IS NOT NULL"):
        path = BIRTHS_BACKEND / c["pdf_path"].replace("\\", "/")
        ok = path.exists() and m.sha256(path) == c["pdf_hash"]
        r.check("Certificates", f"PDF {c['id']}", ok, "hash matches" if ok else f"missing or hash differs: {path}")


def check_audit(r, pg):
    broken = pg.execute("SELECT audit.verify_chain() AS s").fetchone()["s"]
    r.check("Audit", "hash chain intact", broken is None, f"first broken seq: {broken}" if broken else "")
    for stmt in ("UPDATE audit.events SET action = 'x' WHERE seq = 1", "DELETE FROM audit.events WHERE seq = 1"):
        try:
            with pg.transaction():
                pg.execute(stmt)
            r.check("Audit", stmt.split()[0] + " refused", False, "statement succeeded")
        except psycopg.errors.RaiseException:
            r.check("Audit", stmt.split()[0] + " refused", True, "append-only trigger")


def expect(r, conn, section, name, stmt, allowed):
    """Run stmt as a service role inside a rolled-back transaction."""
    try:
        with conn.transaction(force_rollback=True):
            conn.execute(stmt)
        r.check(section, name, allowed, "allowed" if allowed else "UNEXPECTEDLY allowed")
    except (psycopg.errors.InsufficientPrivilege, psycopg.errors.RaiseException) as e:
        r.check(section, name, not allowed, "denied" if not allowed else f"UNEXPECTEDLY denied: {e.diag.message_primary}")


def check_roles(r):
    audit_insert = "INSERT INTO audit.events (service, actor_type, action) VALUES ('{}', 'SYSTEM', 'verify')"
    matrix = {
        "bcs_stats": [
            ("read family.v_stats_births", "SELECT * FROM family.v_stats_births", True),
            ("read clinics.v_geo", "SELECT * FROM clinics.v_geo", True),
            ("read family.parents (names, NINs)", "SELECT * FROM family.parents", False),
            ("read personnel.staff", "SELECT * FROM personnel.staff", False),
            ("read audit.events", "SELECT * FROM audit.events", False),
            ("insert audit event", audit_insert.format("statistics"), True),
        ],
        "bcs_births": [
            ("read family.parents", "SELECT * FROM family.parents", True),
            ("read personnel.v_staff_directory", "SELECT * FROM personnel.v_staff_directory", True),
            ("read personnel.staff (password hashes)", "SELECT * FROM personnel.staff", False),
            ("write clinics.clinics", "UPDATE clinics.clinics SET name = name", False),
            ("read admin.admins", "SELECT * FROM admin.admins", False),
            ("insert audit event", audit_insert.format("births"), True),
            ("update audit event", "UPDATE audit.events SET action = 'x'", False),
        ],
        "bcs_admin": [
            ("write clinics.clinics", "UPDATE clinics.clinics SET name = name", True),
            ("write personnel.staff", "UPDATE personnel.staff SET status = status", True),
            ("read family.v_stats_births", "SELECT * FROM family.v_stats_births", True),
            ("read family.parents", "SELECT * FROM family.parents", False),
            ("write family.births", "UPDATE family.births SET status = status", False),
            ("insert audit event", audit_insert.format("admin"), True),
        ],
    }
    for role, cases in matrix.items():
        with psycopg.connect(bcs_db.conninfo(role)) as conn:
            for name, stmt, allowed in cases:
                expect(r, conn, f"Access: {role}", name, stmt, allowed)


def check_rules(r, pg):
    """Database-level business rules, each tried in a rolled-back transaction."""
    rules = [
        ("last active super admin cannot be deactivated",
         "UPDATE admin.admins SET status = 'INACTIVE' WHERE role = 'SUPER_ADMIN'"),
        ("username shared between admin and staff refused",
         "UPDATE personnel.staff SET username = (SELECT username FROM admin.admins LIMIT 1) "
         "WHERE id = (SELECT id FROM personnel.staff LIMIT 1)"),
        ("civil registrar cannot be assigned to a clinic",
         "WITH s AS (INSERT INTO personnel.staff (first_name, last_name, category, username, password_hash) "
         "VALUES ('T', 'T', 'CIVIL_REGISTRAR', 'verify.registrar', 'x') RETURNING id) "
         "INSERT INTO personnel.staff_assignments (staff_id, clinic_id) "
         "SELECT s.id, (SELECT id FROM clinics.clinics LIMIT 1) FROM s"),
        ("clinic in use cannot be deleted", "DELETE FROM clinics.clinics"),
    ]
    for name, stmt in rules:
        try:
            with pg.transaction(force_rollback=True):
                pg.execute(stmt)
                pg.execute("SET CONSTRAINTS ALL IMMEDIATE")
            r.check("Business rules", name, False, "statement succeeded")
        except (psycopg.errors.RaiseException, psycopg.errors.ForeignKeyViolation) as e:
            r.check("Business rules", name, True, e.diag.message_primary)


def write_report(r, sqlite_path):
    REPORTS.mkdir(exist_ok=True)
    now = datetime.now()
    path = REPORTS / f"verify-{now:%Y-%m-%d-%H%M}.md"
    lines = [f"# Migration verification — {now:%Y-%m-%d %H:%M}", "",
             f"Source: `{sqlite_path.name}` (sha256 `{m.sha256(sqlite_path)[:16]}…`)  ",
             f"Result: **{len(r.rows) - len(r.failed)} of {len(r.rows)} checks passed**", ""]
    section = None
    for sec, name, ok, detail in r.rows:
        if sec != section:
            lines += ["", f"## {sec}", "", "| Check | Result | Detail |", "| --- | --- | --- |"]
            section = sec
        lines.append(f"| {name} | {'pass' if ok else '**FAIL**'} | {detail.replace('|', '/')} |")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--sqlite", type=Path, default=m.DEFAULT_SQLITE)
    ap.add_argument("--test-password", help="also check this password against every account (test data only)")
    args = ap.parse_args()

    r = Report()
    src = sqlite3.connect(f"file:{args.sqlite.as_posix()}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    with psycopg.connect(bcs_db.conninfo(), row_factory=dict_row) as pg:
        check_counts(r, src, pg)
        check_values(r, src, pg)
        check_accounts(r, src, pg, args.test_password)
        check_pdfs(r, pg)
        check_audit(r, pg)
        check_rules(r, pg)
    check_roles(r)
    src.close()

    path = write_report(r, args.sqlite)
    for sec, name, ok, detail in r.failed:
        print(f"FAIL [{sec}] {name}: {detail}")
    print(f"{len(r.rows) - len(r.failed)}/{len(r.rows)} checks passed — report: {path.relative_to(m.ROOT)}")
    return 1 if r.failed else 0


if __name__ == "__main__":
    sys.exit(main())
