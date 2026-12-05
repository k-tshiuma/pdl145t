"""Phase 3 end-to-end check: central login + Births on PostgreSQL.

Drives the APIs through the Births frontend dev server (Vite proxy on :5173), the same
path a browser uses, so the /api/auth cookie scoping is exercised too.

Prerequisites (see database/README.md):
  - PostgreSQL running and migrated (`migrate_sqlite.py --reset` for a clean run)
  - auth service on :3003, Births backend on :3001, Births frontend on :5173

Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/phase3_smoke.py

Creates a maid and a nurse in another clinic (usernames `e2e.*`) plus one birth record;
rerun `migrate_sqlite.py --reset` to return to the migrated data.
"""
import sys
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import bcrypt
import httpx
import psycopg

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402

BASE = "http://localhost:5173/api"
PASSWORD = "Test1234!"  # the migrated test accounts' password
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    return ok


def session(username, password=PASSWORD):
    client = httpx.Client(base_url=BASE, timeout=30)
    r = client.post("/auth/login", json={"username": username, "password": password})
    r.raise_for_status()
    data = r.json()["data"]
    client.headers["Authorization"] = f"Bearer {data['accessToken']}"
    return client, data["user"]


def auth_post(client, path):
    """POST to /auth/* with the refresh cookie sent explicitly.

    The cookie is marked Secure; browsers send it to http://localhost, but httpx does not.
    """
    r = client.post(path, headers={"Cookie": f"bcs_refresh={client.cookies.get('bcs_refresh')}"})
    if "bcs_refresh" in r.cookies:
        new_value = r.cookies["bcs_refresh"]
        client.cookies.clear()
        client.cookies.set("bcs_refresh", new_value)
    return r


def make_staff(owner, category, clinic_name_like):
    username = f"e2e.{category.lower()}.{uuid.uuid4().hex[:6]}"
    pw_hash = bcrypt.hashpw(PASSWORD.encode(), bcrypt.gensalt(4)).decode()
    staff_id = owner.execute(
        "INSERT INTO personnel.staff (first_name, last_name, username, password_hash, category, must_change_password) "
        "VALUES ('E2E', %s, %s, %s, %s, false) RETURNING id", (category.title(), username, pw_hash, category)).fetchone()[0]
    owner.execute("INSERT INTO personnel.staff_assignments (staff_id, clinic_id) "
                  "SELECT %s, id FROM clinics.clinics WHERE name LIKE %s", (staff_id, clinic_name_like))
    return username


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    maid_name = make_staff(owner, "MAID", "%Kinshasa%")
    other_name = make_staff(owner, "NURSE", "%Bukavu%")

    # ── Nurse registers a birth end to end ─────────────────────────────────────
    nurse, user = session("agent.test")
    check("nurse logs in through the proxy", user["roleName"] == "NURSE" and user["healthCenterId"])
    check("refresh cookie set by the login", "bcs_refresh" in nurse.cookies)
    before = nurse.get("/dashboard/stats").json()["data"]["birthsThisMonth"]

    nin = str(uuid.uuid4().int)[:9]
    r = nurse.post("/parents", json={"first_names": "Marie", "last_name": "Essai", "gender": "F",
                                     "birth_date": "1995-04-12", "nin": nin, "territory_id": "ks01c1"})
    check("create mother (area id accepted)", r.status_code == 201, r.text[:200])
    mother_id = r.json()["data"]["id"]

    r = nurse.post("/births/draft", json={"health_center_id": str(uuid.uuid4())})  # body clinic must be ignored
    check("create draft", r.status_code == 201, r.text[:200])
    birth = r.json()["data"]
    check("draft uses the token's clinic, not the body's", birth["health_center_id"] == user["healthCenterId"])
    birth_id = birth["id"]

    check("save draft data", nurse.put(f"/births/{birth_id}/draft", json={"step": 2, "note": "e2e"}).status_code == 200)

    born = (datetime.now() - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
    r = nurse.post(f"/births/{birth_id}/confirm", json={"province_code": "KIN", "child": {
        "first_names": "Junior", "last_name": "Essai", "birth_datetime": born, "gender": "M",
        "mother_id": mother_id, "father_unknown": True, "father_unknown_reason": "e2e"}})
    check("confirm birth", r.status_code == 200, r.text[:300])

    r = nurse.get(f"/births/{birth_id}")
    check("read birth back", r.status_code == 200 and r.json()["data"]["birth"]["status"] == "VALIDATED", r.text[:200])
    check("birth time kept as local wall-clock", r.json()["data"]["child"]["birth_datetime"].startswith(born))

    r = nurse.get(f"/births/{birth_id}/certificate/pdf")
    check("download certificate PDF", r.status_code == 200 and r.content.startswith(b"%PDF"), f"{r.status_code}")

    after = nurse.get("/dashboard/stats").json()["data"]["birthsThisMonth"]
    check("dashboard counts the new birth", after == before + 1, f"{before} -> {after}")
    check("births list includes it", any(b["id"] == birth_id for b in nurse.get("/births?limit=100").json()["data"]["data"]))

    # ── Permissions and clinic isolation ───────────────────────────────────────
    maid, _ = session(maid_name)
    r = maid.post("/births/draft")
    check("maid can create a draft", r.status_code == 201, r.text[:200])
    check("maid cannot confirm", maid.post(f"/births/{r.json()['data']['id']}/confirm", json={}).status_code == 403)
    check("maid cannot download a certificate", maid.get(f"/births/{birth_id}/certificate/pdf").status_code == 403)

    other, _ = session(other_name)
    check("other clinic gets 404 on the birth", other.get(f"/births/{birth_id}").status_code == 404)
    check("other clinic gets 404 on the PDF", other.get(f"/births/{birth_id}/certificate/pdf").status_code == 404)
    check("other clinic's list excludes it",
          all(b["id"] != birth_id for b in other.get("/births?limit=100").json()["data"]["data"]))

    admin, _ = session("admin.national.test")
    check("admin account refused by Births", admin.get("/births").status_code == 403)
    check("no token refused", httpx.get(f"{BASE}/births").status_code == 401)

    # ── Session lifecycle through the proxy ────────────────────────────────────
    r = auth_post(nurse, "/auth/refresh")
    check("refresh via cookie", r.status_code == 200, r.text[:200])
    nurse.headers["Authorization"] = f"Bearer {r.json()['data']['accessToken']}"
    check("refreshed token works on Births", nurse.get("/births?limit=1").status_code == 200)
    check("logout", auth_post(nurse, "/auth/logout").status_code == 200)
    check("refresh after logout refused", auth_post(nurse, "/auth/refresh").status_code == 401)

    # ── Audit trail ─────────────────────────────────────────────────────────────
    nurse_id = owner.execute("SELECT id FROM personnel.staff WHERE username = 'agent.test'").fetchone()[0]
    actions = [a for (a,) in owner.execute(
        "SELECT action FROM audit.events WHERE service = 'births' AND actor_id = %s AND entity_id IS NULL "
        "AND occurred_at > now() - interval '10 minutes'", (nurse_id,))]
    check("Births audit events carry the user", any(a.startswith(f"POST /api/births/{birth_id}/confirm") for a in actions),
          str(actions[-5:]))
    check("audit hash chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
