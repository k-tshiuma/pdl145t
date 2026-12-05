"""Review of possible duplicate parents flagged at sync ("Doublons possibles").

Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/parent_review.py
"""
import random
import string
import sys
import uuid
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import bcs_db, client, make_staff, registration  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def word():
    return "".join(random.choices(string.ascii_lowercase, k=6)).capitalize()


def mother(first, last, birth_date=None, nin=None):
    data = {"first_names": first, "last_name": last, "gender": "F"}
    if birth_date:
        data["birth_date"] = birth_date
    if nin:
        data["nin"] = nin
    return {"client_id": str(uuid.uuid4()), "data": data}


def nin():
    return str(random.randint(100_000_000, 999_999_999))


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    nurse = client("agent.test")
    sync = lambda *recs: nurse.post("/births/sync", json={"records": list(recs)}).json()["data"]["results"]
    flags = lambda: {f["id"]: f for f in nurse.get("/parents/reviews").json()["data"]}
    resolve = lambda fid, **body: nurse.post(f"/parents/reviews/{fid}/resolve", json=body)
    flag_for = lambda parent_id, kind: next(f for f in flags().values() if f["kind"] == kind and f["parent"]["id"] == parent_id)

    # ── A. Same person: merge ─────────────────────────────────────────────────────
    last = word()
    m1, m2 = mother("Esther", last, "1990-01-02"), mother("Esther", last, "1990-01-02")
    sync(registration(mother=m1))
    sync(registration(mother=m2))
    f = flag_for(m2["client_id"], "POSSIBLE_DUPLICATE")
    check("possible duplicate flagged with both records and their children",
          f["candidate"]["id"] == m1["client_id"] and len(f["parent"]["children"]) == 1 and len(f["candidate"]["children"]) == 1)

    maid = client(make_staff(owner, "MAID", "ks01c1"))
    other = client(make_staff(owner, "NURSE", "v-bukavu"))
    check("maid cannot list reviews", maid.get("/parents/reviews").status_code == 403)
    check("another clinic does not see it", f["id"] not in {x["id"] for x in other.get("/parents/reviews").json()["data"]})
    check("another clinic cannot resolve it", other.post(f"/parents/reviews/{f['id']}/resolve", json={"action": "different"}).status_code == 404)
    check("wrong action for the kind → 400", resolve(f["id"], action="confirm").status_code == 400)

    r = resolve(f["id"], action="merge")
    check("merge accepted", r.status_code == 200 and r.json()["data"]["kept_id"] == m1["client_id"], r.text[:200])
    gone = owner.execute("SELECT count(*) FROM family.parents WHERE id = %s", (m2["client_id"],)).fetchone()[0]
    kids = owner.execute("SELECT count(*) FROM family.children WHERE mother_id = %s", (m1["client_id"],)).fetchone()[0]
    check("duplicate record deleted, both children on the kept mother", gone == 0 and kids == 2, f"gone={gone} kids={kids}")
    check("resolving twice → 409", resolve(f["id"], action="merge").status_code == 409)

    # ── B. Different people ───────────────────────────────────────────────────────
    m3 = mother("Esther", last, "1990-01-02")
    sync(registration(mother=m3))
    f3 = flag_for(m3["client_id"], "POSSIBLE_DUPLICATE")
    check("'different people' closes the flag", resolve(f3["id"], action="different").json()["data"]["status"] == "NOT_DUPLICATE")
    check("…and keeps both records", owner.execute("SELECT count(*) FROM family.parents WHERE id IN (%s, %s)",
                                                  (m1["client_id"], m3["client_id"])).fetchone()[0] == 2)

    # ── C. Wrong link by national ID: undo ────────────────────────────────────────
    shared = nin()
    ruth = mother("Ruth", word(), nin=shared)
    sync(registration(mother=ruth))
    typo = mother("Grace", word(), "1988-08-08", nin=shared)  # wrong number typed on the device
    reg5 = registration(mother=typo)
    sync(reg5)
    f5 = flag_for(ruth["client_id"], "NIN_LINK")
    check("link by national ID flagged with what was typed", f5["entered"]["first_names"] == "Grace")
    check("undo with a malformed number → 400", resolve(f5["id"], action="undo", nin="12").status_code == 400)
    check("undo with a number already used → 409", resolve(f5["id"], action="undo", nin=shared).status_code == 409)
    u = resolve(f5["id"], action="undo", nin=None)
    new_id = u.json()["data"]["new_parent_id"]
    row = owner.execute("SELECT p.first_names, p.nin FROM family.children c JOIN family.births b ON b.child_id = c.id "
                        "JOIN family.parents p ON p.id = c.mother_id WHERE b.id = %s", (reg5["client_id"],)).fetchone()
    check("child moved to a new 'Grace' record without the wrong number", row == ("Grace", None) and new_id, str(row))
    ruth_kids = owner.execute("SELECT count(*) FROM family.children WHERE mother_id = %s", (ruth["client_id"],)).fetchone()[0]
    check("Ruth keeps only her own child", ruth_kids == 1, str(ruth_kids))

    # ── D. Correct link: confirm ──────────────────────────────────────────────────
    sync(registration(mother=mother("Ruth", word(), nin=shared)))
    f6 = next(x for x in flags().values() if x["kind"] == "NIN_LINK" and x["parent"]["id"] == ruth["client_id"])
    check("confirming a correct link", resolve(f6["id"], action="confirm").json()["data"]["status"] == "LINK_CONFIRMED")

    # ── E. Different national IDs cannot be merged ────────────────────────────────
    last2 = word()
    a, b = mother("Neema", last2, "1992-03-04", nin=nin()), mother("Neema", last2, "1992-03-04", nin=nin())
    sync(registration(mother=a))
    sync(registration(mother=b))
    f8 = flag_for(b["client_id"], "POSSIBLE_DUPLICATE")
    blocked = resolve(f8["id"], action="merge")
    check("merge refused when the national IDs differ", blocked.status_code == 409 and "différents" in blocked.json()["error"]["message"])

    actions = {x for (x,) in owner.execute("SELECT DISTINCT action FROM audit.events WHERE action LIKE 'PARENT_REVIEW_%%'")}
    check("decisions audited", {"PARENT_REVIEW_MERGED", "PARENT_REVIEW_NOT_DUPLICATE", "PARENT_REVIEW_LINK_UNDONE",
                                "PARENT_REVIEW_LINK_CONFIRMED"} <= actions, str(actions))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
