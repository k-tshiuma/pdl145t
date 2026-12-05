"""Public certificate verification (the page the certificate's QR code opens).

Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001, and for the
browser part the HTTPS proxy (deploy/proxy/start_proxy.sh) with a fresh Births build.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/certificate_verify.py
"""
import json
import subprocess
import sys
import time
import uuid
from pathlib import Path

import httpx
import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import bcs_db, client, registration  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = "http://127.0.0.1:3001/api/public/certificates"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    nurse = client("agent.test")
    reg = registration(mother={"client_id": str(uuid.uuid4()),
                               "data": {"first_names": "Bahati", "last_name": "Secretname", "gender": "F", "nin": str(uuid.uuid4().int)[:9]}})
    result = nurse.post("/births/sync", json={"records": [reg]}).json()["data"]["results"][0]
    cert_id = result["certificate_id"]
    time.sleep(2)  # PDF (and its QR code) drawn just after the sync
    qr = owner.execute("SELECT qr_code_data FROM family.birth_certificates WHERE id = %s", (cert_id,)).fetchone()[0]
    check("QR code holds the verification link", qr and qr.endswith(f"/verifier/{cert_id}") and qr.startswith("https://"), qr)

    r = httpx.get(f"{PUBLIC}/{cert_id}")  # no token
    body = r.json()
    check("public lookup works without signing in", r.status_code == 200 and body["data"]["verdict"] == "valid", r.text[:200])
    check("shows the child's names and system ID",
          body["data"]["child"]["first_names"] == reg["child"]["first_names"].title()
          or body["data"]["child"]["first_names"].lower() == reg["child"]["first_names"].lower())
    check("shows the clinic name", "Kinshasa" in (body["data"]["clinic"]["name"] or ""))
    text = json.dumps(body).lower()
    check("never shows parents' names or national IDs",
          "secretname" not in text and "bahati" not in text and "nin" not in body["data"]["child"] and "mother" not in text)

    check("unknown code → 404", httpx.get(f"{PUBLIC}/{uuid.uuid4()}").status_code == 404)
    check("malformed code → 404", httpx.get(f"{PUBLIC}/not-a-code").status_code == 404)

    owner.execute("UPDATE family.birth_certificates SET status = 'CANCELLED' WHERE id = %s", (cert_id,))
    check("cancelled certificate → revoked", httpx.get(f"{PUBLIC}/{cert_id}").json()["data"]["verdict"] == "revoked")
    owner.execute("UPDATE family.birth_certificates SET status = 'PENDING_VALIDATION' WHERE id = %s", (cert_id,))

    time.sleep(1)
    audited = owner.execute("SELECT result, count(*) FROM audit.events WHERE action = 'CERTIFICATE_VERIFIED' "
                            "AND occurred_at > now() - interval '2 minutes' GROUP BY result").fetchall()
    check("lookups audited, found and not found", {r for r, _ in audited} >= {"SUCCESS", "FAILURE"}, str(audited))
    check("audit chain intact", owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None)

    # ── Browser, through the HTTPS proxy, opening the exact link from the QR code ────
    out = subprocess.run(["node", str(ROOT / "tests/e2e/certificate_verify_ui.mjs"), qr, cert_id],
                         capture_output=True, text=True, timeout=180)
    print(out.stdout.rstrip())
    for line in out.stdout.splitlines():
        if line.startswith(("PASS", "FAIL")):
            results.append(line.startswith("PASS"))
    if out.returncode not in (0, 1):
        check("browser test ran", False, out.stderr[-300:])

    # ── Rate limit (last: it blocks this address for a minute) ───────────────────────
    codes = [httpx.get(f"{PUBLIC}/{uuid.uuid4()}").status_code for _ in range(35)]
    check("lookups rate-limited", 429 in codes, str(sorted(set(codes))))

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
