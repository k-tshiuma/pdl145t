"""Civil registrar: legal validation of the certificates of their territory or city (decision 0001).

Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/registry_validate.py
"""
import json
import re
import sys
import time
import uuid
import zlib
from datetime import date
from pathlib import Path

import bcrypt
import httpx
import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import API, PASSWORD, bcs_db, client, registration  # noqa: E402

BIRTHS_BACKEND = Path(__file__).resolve().parents[2] / "births" / "backend"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def make_registrar(owner, area_id):
    """A civil registrar assigned to a territory or city (no clinic)."""
    username = f"e2e.registrar.{uuid.uuid4().hex[:6]}"
    pw = bcrypt.hashpw(PASSWORD.encode(), bcrypt.gensalt(4)).decode()
    sid = owner.execute("INSERT INTO personnel.staff (first_name, last_name, username, password_hash, category, "
                        "must_change_password) VALUES ('Jeanne', 'Officier', %s, %s, 'CIVIL_REGISTRAR', false) RETURNING id",
                        (username, pw)).fetchone()[0]
    owner.execute("INSERT INTO personnel.staff_assignments (staff_id, area_id) VALUES (%s, %s)", (sid, area_id))
    return username


def pdf_texts(content):
    """Text runs drawn on a pdf-lib page (hex strings in WinAnsi)."""
    texts = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", content, re.S):
        raw = m.group(1)
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            pass
        texts += [bytes.fromhex(h.decode()).decode("cp1252") for h in re.findall(rb"<([0-9A-Fa-f]+)> Tj", raw)]
    return texts


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    nurse = client("agent.test")
    kinshasa = client(make_registrar(owner, "ks01c1"))
    bukavu = client(make_registrar(owner, "v-bukavu"))
    public = httpx.Client(base_url=API, timeout=30)

    regs = [registration(), registration(), registration()]
    synced = nurse.post("/births/sync", json={"records": regs}).json()["data"]["results"]
    certs = [r["certificate_id"] for r in synced]
    check("nurse registers three births (pre-registration certificates)", all(certs), str(synced)[:200])
    time.sleep(3)  # the pre-registration PDFs are drawn just after the sync

    check("a nurse cannot open the registrar's list", nurse.get("/registry/pending").status_code == 403)
    pending = {a["id"]: a for a in kinshasa.get("/registry/pending").json()["data"]}
    a1 = pending.get(certs[0])
    check("Kinshasa registrar sees the three acts", set(certs) <= set(pending))
    check("act shows child, mother, clinic and who pre-registered it",
          a1 and a1["child"]["first_names"] and a1["mother"]["last_name"] and a1["clinic"]
          and a1["issued_by"]["category"] == "NURSE" and a1["system_id"].startswith("PDL-KIN-"), str(a1)[:300])
    check("a registrar of another area does not see them",
          not set(certs) & {a["id"] for a in bukavu.get("/registry/pending").json()["data"]})
    check("nor can validate them", bukavu.post(f"/registry/{certs[0]}/validate").status_code == 404)

    old_pdf = owner.execute("SELECT pdf_path FROM family.birth_certificates WHERE id = %s", (certs[0],)).fetchone()[0]
    r = kinshasa.post(f"/registry/{certs[0]}/validate")
    number = r.json().get("data", {}).get("certificate_number", "")
    year = date.today().year
    check("validation assigns the act number <PROV>-<AREA>-<year>-<seq>",
          r.status_code == 200 and re.fullmatch(rf"KIN-KS01C1-{year}-\d{{6}}", number), r.text[:200])
    check("validating twice → 409", kinshasa.post(f"/registry/{certs[0]}/validate").status_code == 409)
    row = owner.execute("SELECT bc.legal_status, bc.status, bc.certificate_number, s.username, bc.pdf_path "
                        "FROM family.birth_certificates bc JOIN personnel.staff s ON s.id = bc.validated_by "
                        "WHERE bc.id = %s", (certs[0],)).fetchone()
    check("certificate legally validated, certified, by the registrar",
          row and row[:3] == ("LEGALLY_VALIDATED", "CERTIFIED", number) and row[3].startswith("e2e.registrar."), str(row))
    check("PDF reissued, the pre-registration file kept",
          row and row[4] != old_pdf and (BIRTHS_BACKEND / old_pdf).exists() and (BIRTHS_BACKEND / row[4]).exists(),
          f"{old_pdf} → {row and row[4]}")

    pdf = kinshasa.get(f"/registry/{certs[0]}/pdf")
    texts = pdf_texts(pdf.content) if pdf.status_code == 200 else []
    check("validated PDF: title, act number, registrar's name, no pre-registration warning",
          "- ACTE VALIDÉ PAR L'OFFICIER D'ÉTAT CIVIL -" in texts and f"N° de l'acte : {number}" in texts
          and any("par Jeanne Officier, officier d'état civil" in t for t in texts)
          and not any("pré-enregistrement" in t.lower() for t in texts), str(texts[:8]))

    second = kinshasa.post(f"/registry/{certs[2]}/validate").json().get("data", {}).get("certificate_number", "")
    check("next act number follows in the same area and year",
          second.endswith(f"-{int(number.rsplit('-', 1)[1]) + 1:06d}") if number else False, second)

    v = public.get(f"/public/certificates/{certs[0]}").json()["data"]["certificate"]
    check("QR verification: legally validated, act number and date",
          v["legal_status"] == "LEGALLY_VALIDATED" and v["number"] == number and v["validated_at"], str(v))

    check("refusal needs a reason", kinshasa.post(f"/registry/{certs[1]}/refuse", json={"reason": "non"}).status_code == 400)
    ref = kinshasa.post(f"/registry/{certs[1]}/refuse", json={"reason": "Filiation à vérifier avec la mère"})
    check("registrar refuses with a reason", ref.status_code == 200, ref.text[:200])
    check("a refused act cannot be validated", kinshasa.post(f"/registry/{certs[1]}/validate").status_code == 409)
    body = public.get(f"/public/certificates/{certs[1]}").text
    check("QR verification shows the refusal, not its reason",
          json.loads(body)["data"]["certificate"]["legal_status"] == "REFUSED" and "Filiation" not in body)
    left = {a["id"] for a in kinshasa.get("/registry/pending").json()["data"]}
    check("validated and refused acts leave the list", not set(certs) & left)

    actions = [a for (a,) in owner.execute(
        "SELECT action FROM audit.events WHERE entity_id = ANY(%s) ORDER BY id", ([str(c) for c in certs],))]
    check("validations and refusal audited",
          actions.count("CERTIFICATE_LEGALLY_VALIDATED") == 2 and "CERTIFICATE_REFUSED_BY_REGISTRAR" in actions, str(actions))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
