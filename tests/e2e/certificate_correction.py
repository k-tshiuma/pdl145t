"""Acts refused by the civil registrar: the clinic corrects and sends them back, or cancels them.

Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/certificate_correction.py
"""
import random
import sys
import time
from pathlib import Path

import httpx
import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import API, bcs_db, client, make_staff, registration  # noqa: E402
from registry_validate import make_registrar, pdf_texts  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def nin():
    return str(random.randint(100_000_000, 999_999_999))


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    nurse = client("agent.test")
    maid = client(make_staff(owner, "MAID", "ks01c1"))
    other = client(make_staff(owner, "NURSE", "v-bukavu"))
    registrar = client(make_registrar(owner, "ks01c1"))
    public = httpx.Client(base_url=API, timeout=30)

    to_fix, to_cancel = registration(), registration()
    synced = nurse.post("/births/sync", json={"records": [to_fix, to_cancel]}).json()["data"]["results"]
    fix_id, cancel_id = (r["certificate_id"] for r in synced)
    time.sleep(3)  # the pre-registration PDFs are drawn just after the sync
    for cid in (fix_id, cancel_id):
        registrar.post(f"/registry/{cid}/refuse", json={"reason": "Nom de l'enfant mal orthographié"})

    refused = {a["id"]: a for a in nurse.get("/certificates/refused").json()["data"]}
    a = refused.get(fix_id)
    check("the clinic sees its refused acts", {fix_id, cancel_id} <= set(refused))
    check("with the registrar's reason, who refused and when",
          a and a["reason"] == "Nom de l'enfant mal orthographié" and a["refused_by"] == "Jeanne Officier" and a["refused_at"],
          str(a)[:300])
    check("and the details to correct (child, mother)",
          a and a["child"]["first_names"] and a["mother"] and a["mother"]["id"], str(a)[:300])
    check("a maid cannot open the list", maid.get("/certificates/refused").status_code == 403)
    check("another clinic does not see them", not {fix_id, cancel_id} & {x["id"] for x in other.get("/certificates/refused").json()["data"]})

    child = {**a["child"], "last_name": "Mukendi", "birth_datetime": a["child"]["birth_datetime"][:16]}
    mother = {k: a["mother"][k] for k in ("first_names", "last_name", "post_names", "nin", "birth_date")}
    mother_nin = nin()
    body = {"child": child, "mother": {**mother, "nin": mother_nin}}
    check("another clinic cannot correct them", other.post(f"/certificates/{fix_id}/resubmit", json=body).status_code == 404)
    bad = nurse.post(f"/certificates/{fix_id}/resubmit", json={**body, "child": {**child, "last_name": "M"}})
    check("invalid corrections refused (400)", bad.status_code == 400, bad.text[:200])

    old_pdf = owner.execute("SELECT pdf_path FROM family.birth_certificates WHERE id = %s", (fix_id,)).fetchone()[0]
    r = nurse.post(f"/certificates/{fix_id}/resubmit", json=body)
    check("nurse corrects and resubmits", r.status_code == 200 and sorted(r.json()["data"]["corrected"]) == ["child", "mother"], r.text[:200])
    check("resubmitting twice → 409", nurse.post(f"/certificates/{fix_id}/resubmit", json=body).status_code == 409)
    row = owner.execute(
        "SELECT c.last_name, s.username, m.nin, bc.rejection_reason, bc.notes, bc.legal_status, bc.pdf_path "
        "FROM family.birth_certificates bc JOIN family.births b ON b.id = bc.birth_id "
        "JOIN family.children c ON c.id = b.child_id JOIN family.parents m ON m.id = c.mother_id "
        "JOIN personnel.staff s ON s.id = c.updated_by WHERE bc.id = %s", (fix_id,)).fetchone()
    check("child and mother corrected, by the nurse", row and row[:3] == ("Mukendi", "agent.test", mother_nin), str(row))
    check("refusal cleared, kept in the notes", row and row[3] is None and "Nom de l'enfant mal orthographié" in row[4]
          and row[5] == "PRE_REGISTRATION", str(row))
    time.sleep(1)
    texts = pdf_texts(nurse.get(f"/births/{to_fix['client_id']}/certificate/pdf").content)
    check("pre-registration PDF reissued with the correction",
          row and row[6] != old_pdf and any("Mukendi" in t for t in texts), f"{old_pdf} → {row and row[6]}")
    check("the act left the clinic's refused list", fix_id not in {x["id"] for x in nurse.get("/certificates/refused").json()["data"]})

    pending = {x["id"]: x for x in registrar.get("/registry/pending").json()["data"]}
    check("back in the registrar's list, with the previous refusal",
          fix_id in pending and "Nom de l'enfant mal orthographié" in (pending[fix_id]["history"] or ""), str(pending.get(fix_id))[:200])
    v = registrar.post(f"/registry/{fix_id}/validate")
    check("the registrar can now validate it", v.status_code == 200 and v.json()["data"]["certificate_number"], v.text[:200])

    c2 = refused[cancel_id]
    clash = {"child": {**c2["child"], "birth_datetime": c2["child"]["birth_datetime"][:16]},
             "mother": {**{k: c2["mother"][k] for k in ("first_names", "last_name", "post_names", "birth_date")}, "nin": mother_nin}}
    taken = nurse.post(f"/certificates/{cancel_id}/resubmit", json=clash)
    check("a NIN already on another person's record → 409", taken.status_code == 409 and mother_nin in taken.text, taken.text[:200])
    check("cancelling needs a reason", nurse.post(f"/certificates/{cancel_id}/cancel", json={"reason": "non"}).status_code == 400)
    k = nurse.post(f"/certificates/{cancel_id}/cancel", json={"reason": "Naissance enregistrée deux fois"})
    check("nurse cancels the other act", k.status_code == 200, k.text[:200])
    row = owner.execute("SELECT bc.status, b.status, b.cancellation_reason FROM family.birth_certificates bc "
                        "JOIN family.births b ON b.id = bc.birth_id WHERE bc.id = %s", (cancel_id,)).fetchone()
    check("certificate and birth cancelled, with the reason", row == ("CANCELLED", "CANCELLED", "Naissance enregistrée deux fois"), str(row))
    check("QR verification: no longer valid", public.get(f"/public/certificates/{cancel_id}").json()["data"]["verdict"] == "revoked")
    check("cancelled act in neither list",
          cancel_id not in {x["id"] for x in nurse.get("/certificates/refused").json()["data"]}
          and cancel_id not in {x["id"] for x in registrar.get("/registry/pending").json()["data"]})

    actions = [x for (x,) in owner.execute("SELECT action FROM audit.events WHERE entity_id IN (%s, %s) ORDER BY id",
                                           (fix_id, cancel_id))]
    check("correction and cancellation audited",
          {"CERTIFICATE_CORRECTED_RESUBMITTED", "CERTIFICATE_CANCELLED_AFTER_REFUSAL"} <= set(actions), str(actions))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
