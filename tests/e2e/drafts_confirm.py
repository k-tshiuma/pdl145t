"""Maids' drafts: listed for doctors and nurses of the same clinic, confirmed or rejected.

Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/drafts_confirm.py
"""
import sys
from pathlib import Path

import httpx
import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import bcs_db, client, make_staff, registration  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    maid = client(make_staff(owner, "MAID", "ks01c1"))
    nurse = client("agent.test")
    other = client(make_staff(owner, "NURSE", "v-bukavu"))
    sync = lambda c, *recs: c.post("/births/sync", json={"records": list(recs)}).json()["data"]["results"]

    first, second = registration(clinical={"apgar_5min": "9"}), registration()
    drafts = sync(maid, first, second)
    check("maid registrations saved as drafts", [d["status"] for d in drafts] == ["saved_as_draft"] * 2)

    check("maid cannot list drafts", maid.get("/births/drafts").status_code == 403)
    listed = nurse.get("/births/drafts").json()["data"]
    mine = {d["id"]: d for d in listed}
    d1 = mine.get(first["client_id"])
    check("nurse sees both drafts", first["client_id"] in mine and second["client_id"] in mine)
    check("draft shows child, mother, who registered it and the care data",
          d1 and d1["child"]["first_names"] and d1["mother"]["last_name"] == "Sync"
          and d1["registered_by"]["category"] == "MAID" and d1["clinical"]["apgar_5min"] == 9, str(d1)[:300])
    check("another clinic does not see them",
          not any(d["id"] in mine for d in other.get("/births/drafts").json()["data"]))
    check("another clinic cannot confirm", other.post(f"/births/{first['client_id']}/draft/confirm").status_code == 404)

    r = nurse.post(f"/births/{first['client_id']}/draft/confirm")
    body = r.json().get("data", {})
    check("nurse confirms → system ID and certificate",
          r.status_code == 200 and str(body.get("child_system_id")).startswith("PDL-KIN-") and body.get("certificate_id"), r.text[:200])
    check("confirming twice → 409", nurse.post(f"/births/{first['client_id']}/draft/confirm").status_code == 409)
    row = owner.execute("SELECT b.status, b.validated_by = s.id FROM family.births b, personnel.staff s "
                        "WHERE b.id = %s AND s.username = 'agent.test'", (first["client_id"],)).fetchone()
    check("birth validated by the nurse", row == ("VALIDATED", True), str(row))
    check("confirmed draft leaves the list",
          first["client_id"] not in {d["id"] for d in nurse.get("/births/drafts").json()["data"]})

    short = nurse.post(f"/births/{second['client_id']}/draft/reject", json={"reason": "no"})
    check("rejection needs a reason", short.status_code == 400)
    rej = nurse.post(f"/births/{second['client_id']}/draft/reject", json={"reason": "Doublon avec un autre dossier"})
    check("nurse rejects with a reason", rej.status_code == 200 and rej.json()["data"]["status"] == "CANCELLED")
    check("rejected draft cannot be confirmed", nurse.post(f"/births/{second['client_id']}/draft/confirm").status_code == 409)
    reason = owner.execute("SELECT cancellation_reason FROM family.births WHERE id = %s", (second["client_id"],)).fetchone()[0]
    check("reason stored", reason == "Doublon avec un autre dossier")

    import time
    time.sleep(2)  # the PDF is drawn just after the confirmation
    pdf = nurse.get(f"/births/{first['client_id']}/certificate/pdf")
    check("certificate PDF available", pdf.status_code == 200 and pdf.content.startswith(b"%PDF"))
    actions = {a for (a,) in owner.execute(
        "SELECT action FROM audit.events WHERE entity_id IN (%s, %s)", (first["client_id"], second["client_id"]))}
    check("confirmation and rejection audited", {"DRAFT_CONFIRMED", "DRAFT_REJECTED"} <= actions, str(actions))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
