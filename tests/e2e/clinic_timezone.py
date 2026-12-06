"""Certificates print registration and issue dates in the clinic's time zone, and the birth
time exactly as entered, whatever the server's own time zone.

Prerequisites: PostgreSQL at migration 0006, login service :3003, Births API :3001.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/clinic_timezone.py
"""
import re
import sys
import time
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
from phase7_sync import bcs_db, client, make_staff  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def pdf_texts(content):
    texts = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", content, re.S):
        raw = m.group(1)
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            pass
        texts += [bytes.fromhex(h.decode()).decode("latin-1") for h in re.findall(rb"<([0-9A-Fa-f]+)> Tj", raw)]
    return texts


def after(texts, label):
    return texts[texts.index(label) + 1] if label in texts else ""


def register(c, offset_hours):
    local_now = datetime.now(timezone(timedelta(hours=offset_hours)))
    born = (local_now - timedelta(hours=5)).replace(second=0, microsecond=0)
    rec = {"client_id": str(uuid.uuid4()), "recorded_at": local_now.isoformat(timespec="seconds"), "offline": False,
           "father_unknown": True, "father_unknown_reason": "test",
           "mother": {"client_id": str(uuid.uuid4()), "data": {"first_names": "Furaha", "last_name": "Fuseau", "gender": "F"}},
           "child": {"first_names": "Tumaini", "last_name": "Fuseau", "birth_datetime": born.strftime("%Y-%m-%dT%H:%M"),
                     "gender": "F"}}
    res = c.post("/births/sync", json={"records": [rec]}).json()["data"]["results"][0]
    assert res["status"] == "created", res
    time.sleep(2)
    pdf = c.get(f"/births/{rec['client_id']}/certificate/pdf")
    return pdf_texts(pdf.content), born


def main():
    owner = psycopg.connect(bcs_db.conninfo(), autocommit=True)
    zones = dict(owner.execute("SELECT a.id, c.timezone FROM clinics.clinics c JOIN clinics.areas a ON a.id = c.area_id").fetchall())
    check("Kinshasa clinic on Africa/Kinshasa, Bukavu clinic on Africa/Lubumbashi",
          zones.get("ks01c1") == "Africa/Kinshasa" and zones.get("v-bukavu") == "Africa/Lubumbashi", str(zones))
    print(f"(this machine's own time zone: {datetime.now().astimezone().tzname()})")

    for label, c, offset in (("Kinshasa", client("agent.test"), 1),
                             ("Bukavu", client(make_staff(owner, "NURSE", "v-bukavu")), 2)):
        texts, born = register(c, offset)
        local = datetime.now(timezone(timedelta(hours=offset)))
        printed = after(texts, "Date d'enregistrement :")
        ok_hour = any(printed.startswith((local - timedelta(minutes=m)).strftime("%d/%m/%Y %H:")) for m in (0, 1))
        check(f"{label}: registration time in the clinic's zone (UTC+{offset})", ok_hour,
              f"printed {printed!r}, local {local:%d/%m/%Y %H:%M}")
        issued = next((t for t in texts if t.startswith("Date d'émission")), "")
        check(f"{label}: issue date in the clinic's zone", issued.endswith(local.strftime("%d/%m/%Y")), issued)
        check(f"{label}: birth time printed as entered", after(texts, "Date et heure de naissance :")
              == born.strftime("%d/%m/%Y %H:%M:00"), after(texts, "Date et heure de naissance :"))

    # A clinic moved by an administrator keeps a zone the database can always fill.
    new_id = owner.execute("INSERT INTO clinics.clinics (name, area_id) VALUES ('E2E Fuseau', 'v-bukavu') RETURNING id").fetchone()[0]
    zone = owner.execute("SELECT timezone FROM clinics.clinics WHERE id = %s", (new_id,)).fetchone()[0]
    owner.execute("DELETE FROM clinics.clinics WHERE id = %s", (new_id,))
    check("a clinic created without a zone gets its province's", zone == "Africa/Lubumbashi", zone)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
