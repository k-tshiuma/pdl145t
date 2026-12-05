"""Phase 7 API check: POST /api/births/sync (offline registration queue).

Prerequisites: PostgreSQL migrated (`migrate_sqlite.py --reset` for a clean run), login
service on :3003 and Births API on :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/phase7_sync.py
"""
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt
import httpx
import psycopg

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402

AUTH, API = "http://127.0.0.1:3003/api", "http://127.0.0.1:3001/api"
PASSWORD = "Test1234!"
TZ = timezone(timedelta(hours=1))  # Kinshasa (WAT)
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def client(username):
    token = httpx.post(f"{AUTH}/auth/login", json={"username": username, "password": PASSWORD}).json()["data"]["accessToken"]
    return httpx.Client(base_url=API, headers={"Authorization": f"Bearer {token}"}, timeout=60)


def registration(*, born_hours_ago=2, recorded_hours_ago=0, mother=None, child_name=None, **extra):
    now = datetime.now(TZ)
    recorded = now - timedelta(hours=recorded_hours_ago)
    born = recorded - timedelta(hours=born_hours_ago)
    return {
        "client_id": str(uuid.uuid4()),
        "recorded_at": recorded.isoformat(timespec="seconds"),
        "offline": recorded_hours_ago > 0,
        "father_unknown": True, "father_unknown_reason": "test",
        "mother": mother or {"client_id": str(uuid.uuid4()),
                             "data": {"first_names": "Esther", "last_name": "Sync", "gender": "F", "birth_date": "1994-02-03"}},
        "child": {"first_names": child_name or f"Enfant {uuid.uuid4().hex[:5]}".replace("0", "a").replace("1", "b")
                  .replace("2", "c").replace("3", "d").replace("4", "e").replace("5", "f").replace("6", "g")
                  .replace("7", "h").replace("8", "i").replace("9", "j"),
                  "last_name": "Sync", "birth_datetime": born.strftime("%Y-%m-%dT%H:%M"), "gender": "F"},
        **extra,
    }


def make_staff(owner, category, clinic_area):
    username = f"e2e.{category.lower()}.{uuid.uuid4().hex[:6]}"
    pw = bcrypt.hashpw(PASSWORD.encode(), bcrypt.gensalt(4)).decode()
    sid = owner.execute("INSERT INTO personnel.staff (first_name, last_name, username, password_hash, category, "
                        "must_change_password) VALUES ('E2E', 'Sync', %s, %s, %s, false) RETURNING id",
                        (username, pw, category)).fetchone()[0]
    owner.execute("INSERT INTO personnel.staff_assignments (staff_id, clinic_id) SELECT %s, id FROM clinics.clinics "
                  "WHERE area_id = %s", (sid, clinic_area))
    return username


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    nurse = client("agent.test")
    sync = lambda c, *recs: c.post("/births/sync", json={"records": list(recs)}).json()["data"]["results"]

    # ── Online registration with care data ────────────────────────────────────────
    reg = registration(
        clinical={"physical_exam_done": True, "apgar_1min": "8", "apgar_5min": "9", "blood_group": "O", "blood_rhesus": "POS"},
        vaccines={"hepatitis_b_administered": True, "hepatitis_b_batch": "HB-01", "bcg_administered": False,
                  "vitamin_k_administered": True, "ophthalmic_administered": True})
    [r] = sync(nurse, reg)
    check("nurse registration validated", r["status"] == "created" and r["certificate_id"], str(r))
    check("system ID uses the clinic's province (Kinshasa)", str(r.get("child_system_id")).startswith("PDL-KIN-"))
    rows = owner.execute("SELECT (SELECT apgar_5min FROM family.clinical_examinations WHERE birth_id = %s),"
                         "(SELECT count(*) FROM family.vaccines WHERE birth_id = %s),"
                         "(SELECT count(*) FROM family.care WHERE birth_id = %s),"
                         "(SELECT recorded_at IS NOT NULL FROM family.births WHERE id = %s)",
                         (reg["client_id"],) * 4).fetchone()
    check("clinical exam, 2 vaccines and 2 care rows saved", rows == (9, 2, 2, True), str(rows))

    # ── Idempotency ───────────────────────────────────────────────────────────────
    [again] = sync(nurse, reg)
    check("same registration twice → already_received, same IDs",
          again["status"] == "already_received" and again["child_system_id"] == r["child_system_id"])
    twin = registration()
    with ThreadPoolExecutor(2) as pool:
        outcomes = sorted(x[0]["status"] for x in pool.map(lambda _: sync(client("agent.test"), twin), range(2)))
    check("two simultaneous sends → one created, one already_received", outcomes == ["already_received", "created"], str(outcomes))
    n = owner.execute("SELECT count(*) FROM family.births WHERE id = %s", (twin["client_id"],)).fetchone()[0]
    check("…and only one birth row", n == 1)

    # ── Offline timing rules ──────────────────────────────────────────────────────
    [late_sync] = sync(nurse, registration(born_hours_ago=20, recorded_hours_ago=30))
    check("recorded offline 20 h after birth, synced 30 h later → accepted", late_sync["status"] == "created", str(late_sync))
    [too_late] = sync(nurse, registration(born_hours_ago=30))
    check("recorded 30 h after birth → rejected", too_late["status"] == "rejected" and "24 heures" in too_late["error"])
    future = registration()
    future["recorded_at"] = (datetime.now(TZ) + timedelta(hours=2)).isoformat(timespec="seconds")
    [clock] = sync(nurse, future)
    check("device clock in the future → rejected", clock["status"] == "rejected" and "horloge" in clock["error"])

    # ── Parents ───────────────────────────────────────────────────────────────────
    nin = str(uuid.uuid4().int)[:9]
    first = registration(mother={"client_id": str(uuid.uuid4()),
                                 "data": {"first_names": "Ruth", "last_name": "Nin", "gender": "F", "nin": nin}})
    sync(nurse, first)
    second = registration(mother={"client_id": str(uuid.uuid4()),
                                  "data": {"first_names": "Ruth", "last_name": "Nin", "gender": "F", "nin": nin}})
    [linked] = sync(nurse, second)
    check("same national ID on another device → linked to the existing mother",
          linked["status"] == "created" and linked["warnings"][0]["type"] == "parent_linked_by_nin", str(linked))
    [similar] = sync(nurse, registration())  # another "Esther Sync, 1994-02-03"
    check("same name and birth date → created and flagged for review",
          any(w["type"] == "possible_duplicate_parent" for w in similar["warnings"]), str(similar))
    dup = registration(mother={"id": first["mother"]["client_id"]}, child_name=first["child"]["first_names"])
    dup["child"]["birth_datetime"] = first["child"]["birth_datetime"]
    [dupe] = sync(nurse, dup)
    check("same child, same mother, same day → rejected", dupe["status"] == "rejected", str(dupe))

    # ── Roles, clinics and batches ────────────────────────────────────────────────
    maid = client(make_staff(owner, "MAID", "ks01c1"))
    [m] = sync(maid, registration())
    check("maid registration kept as a draft, no certificate",
          m["status"] == "saved_as_draft" and not m["certificate_id"] and not m["child_system_id"], str(m))
    bukavu = client(make_staff(owner, "NURSE", "v-bukavu"))
    [b] = sync(bukavu, registration())
    check("Bukavu clinic → Sud-Kivu prefix", str(b.get("child_system_id")).startswith("PDL-SDK-"), str(b))
    bad, good = registration(), registration()
    bad["child"]["first_names"] = "X"
    res = sync(nurse, bad, good)
    check("a bad record does not block the rest of the batch",
          [x["status"] for x in res] == ["rejected", "created"], str([x["status"] for x in res]))

    receipts = owner.execute("SELECT count(*), count(*) FILTER (WHERE offline) FROM family.sync_receipts").fetchone()
    check("receipts recorded, offline ones marked", receipts[0] >= 9 and receipts[1] >= 1, str(receipts))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)
    pdf = nurse.get(f"/births/{reg['client_id']}/certificate/pdf")
    check("certificate PDF available after sync", pdf.status_code == 200 and pdf.content.startswith(b"%PDF"))

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
