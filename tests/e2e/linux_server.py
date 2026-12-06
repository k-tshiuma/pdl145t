"""End-to-end check of a server installed with deploy/linux/install.sh.

Runs against the test server container (see docs/golive-linux.md, "Tested"): Ubuntu 24.04
with systemd, HTTPS published on 127.0.0.1:9543 and HTTP on 127.0.0.1:9180, installed with
--domain bcs-test.local. Everything goes through Apache, as a user's browser would.
Run from the repository root:
  admin/backend/.venv/Scripts/python tests/e2e/linux_server.py
"""
import re
import subprocess
import sys
import time
import uuid
import zlib
from datetime import datetime, timedelta, timezone

import httpx

CONTAINER = "bcs-linux-test"
DOMAIN = "bcs-test.local"
HTTPS = "https://127.0.0.1:9543"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))


def sh(cmd, check_rc=False):
    out = subprocess.run(["docker", "exec", CONTAINER, "bash", "-c", cmd], capture_output=True, text=True)
    if check_rc and out.returncode:
        raise RuntimeError(f"{cmd}: {out.stderr or out.stdout}")
    return out


def app(name):
    """Client for one app through the proxy (Host header picks the site, as DNS would)."""
    return httpx.Client(base_url=HTTPS, headers={"Host": f"{name}.{DOMAIN}"}, verify=False, timeout=30)


def first_login(client, username, one_time, new_password):
    r = client.post("/api/auth/login", json={"username": username, "password": one_time}).json()["data"]
    assert r.get("passwordChangeRequired"), r
    r = client.post("/api/auth/change-password", json={"username": username, "currentPassword": one_time,
                                                         "newPassword": new_password})
    assert r.status_code == 200, r.text
    client.headers["Authorization"] = f"Bearer {r.json()['data']['accessToken']}"


def pdf_texts(content):
    """Text runs drawn on a pdf-lib page (hex strings in the content streams)."""
    texts = []
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", content, re.S):
        raw = m.group(1)
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            pass
        texts += [bytes.fromhex(h.decode()).decode("latin-1") for h in re.findall(rb"<([0-9A-Fa-f]+)> Tj", raw)]
    return texts


def wait_healthy(seconds=240):
    deadline = time.time() + seconds
    while time.time() < deadline:
        if sh("systemctl start bcs-job@healthcheck.service").returncode == 0:
            return True
        time.sleep(10)
    return False


def main():
    # ── Install result ─────────────────────────────────────────────────────────────
    units = sh("systemctl is-active bcs-admin bcs-births bcs-stats apache2 docker").stdout.split()
    check("services active (3 APIs, Apache, Docker)", units == ["active"] * 5, str(units))
    enabled = sh("systemctl is-enabled bcs-admin bcs-births bcs-stats apache2 bcs-backup.timer "
                 "bcs-restore-check.timer bcs-healthcheck.timer").stdout.split()
    check("services and timers start at boot", set(enabled) == {"enabled"}, str(enabled))
    users = set(sh("ps -o user= -C node -C uvicorn").stdout.split())
    check("APIs run as the unprivileged bcs user", users == {"bcs"}, str(users))
    listening = sh("ss -Htln").stdout
    exposed = [l.split()[3] for l in listening.splitlines()
               if re.search(r":(3001|3002|3003|5432)$", l.split()[3]) and not l.split()[3].startswith(("127.0.0.1", "[::1]"))]
    check("APIs and PostgreSQL listen on 127.0.0.1 only", not exposed, str(exposed))
    check("secrets readable by root and bcs only",
          sh("stat -c '%a %U:%G' /opt/bcs/deploy/.env /opt/bcs/deploy/keys/jwt_private.pem").stdout.split()
          == ["640", "root:bcs", "640", "root:bcs"])
    check("no test data: geography only",
          sh("docker exec bcs-postgres psql -U bcs_owner -d bcs -tAc \"SELECT (SELECT count(*) FROM clinics.provinces)"
             "||','||(SELECT count(*) FROM family.parents)||','||(SELECT count(*) FROM personnel.staff)\"").stdout.strip()
          .startswith("26,0,"))

    # ── HTTP → HTTPS, headers ──────────────────────────────────────────────────────
    r = httpx.get("http://127.0.0.1:9180/verifier", headers={"Host": f"births.{DOMAIN}"})
    check("port 80 redirects to HTTPS", r.status_code == 301 and r.headers["location"] == f"https://births.{DOMAIN}/verifier")
    births, admin, stats = app("births"), app("admin"), app("stats")
    home = births.get("/")
    check("Births app served over HTTPS with security headers",
          home.status_code == 200 and '<div id="root">' in home.text
          and "max-age=31536000" in home.headers.get("strict-transport-security", "")
          and home.headers.get("x-frame-options") == "DENY")
    check("Statistics and Administration apps served",
          stats.get("/").status_code == 200 and admin.get("/").status_code == 200)

    # ── First super administrator ──────────────────────────────────────────────────
    out = sh("cd /opt/bcs/admin/backend && sudo -u bcs .venv/bin/python scripts/create_super_admin.py "
             "--username chef.admin --first-name Nadia --last-name Mbuyi")
    m = re.search(r"one-time password: (\S+)", out.stdout)
    check("create_super_admin.py prints a one-time password", m, out.stdout + out.stderr)
    again = sh("cd /opt/bcs/admin/backend && sudo -u bcs .venv/bin/python scripts/create_super_admin.py "
               "--username autre --first-name A --last-name B")
    check("a second super administrator by script is refused", again.returncode != 0 and "already exists" in again.stderr)
    first_login(admin, "chef.admin", m.group(1), "Kivu-lac-bleu-2026")
    check("super administrator signs in and replaces the one-time password", True)

    # ── Clinic and nurse, created in the Administration app ─────────────────────────
    r = admin.post("/api/admin/clinics", json={"name": "Centre de Santé Ibanda", "area_id": "v-bukavu", "code": None})
    check("clinic created", r.status_code == 201, r.text[:200])
    clinic_id = r.json()["data"]["id"]
    r = admin.post("/api/admin/staff", json={
        "first_name": "Aline", "last_name": "Furaha", "national_id": "NIN-SRV-1", "service_number": "SRV-1",
        "category": "NURSE", "username": "aline.furaha", "clinic_id": clinic_id})
    check("nurse created", r.status_code == 201, r.text[:200])
    first_login(births, "aline.furaha", r.json()["oneTimePassword"], "Mama-na-mwana-55")
    check("nurse signs in to Births and replaces the one-time password", True)

    # ── A registration, its certificate and the QR verification ─────────────────────
    now = datetime.now(timezone(timedelta(hours=2)))  # Bukavu
    born = now - timedelta(hours=3)
    rec = {"client_id": str(uuid.uuid4()), "recorded_at": now.isoformat(timespec="seconds"), "offline": False,
           "father_unknown": True, "father_unknown_reason": "test serveur",
           "mother": {"client_id": str(uuid.uuid4()), "data": {"first_names": "Neema", "last_name": "Serveur", "gender": "F"}},
           "child": {"first_names": "Baraka", "last_name": "Serveur", "birth_datetime": born.strftime("%Y-%m-%dT%H:%M"), "gender": "M"}}
    res = births.post("/api/births/sync", json={"records": [rec]}).json()["data"]["results"][0]
    check("birth registered, ID from the clinic's province (South Kivu)",
          res["status"] == "created" and res["child_system_id"].startswith("PDL-SDK-"), str(res))
    time.sleep(3)
    pdf = births.get(f"/api/births/{rec['client_id']}/certificate/pdf")
    check("certificate PDF downloaded", pdf.status_code == 200 and pdf.content[:5] == b"%PDF-", str(pdf.status_code))
    texts = pdf_texts(pdf.content)
    printed = texts[texts.index("Date d'enregistrement :") + 1] if "Date d'enregistrement :" in texts else ""
    kinshasa = datetime.now(timezone(timedelta(hours=1)))
    check("registration date printed in the server's time zone (Kinshasa)",
          printed.startswith(kinshasa.strftime("%d/%m/%Y %H:")) or printed.startswith(
              (kinshasa - timedelta(minutes=1)).strftime("%d/%m/%Y %H:")), f"printed {printed!r}, Kinshasa {kinshasa:%d/%m/%Y %H:%M}")
    cert_id = res["certificate_id"]
    qr = sh(f"docker exec bcs-postgres psql -U bcs_owner -d bcs -tAc "
            f"\"SELECT qr_code_data FROM family.birth_certificates WHERE id = '{cert_id}'\"").stdout.strip()
    check("QR code points to this server's verification page", qr == f"https://births.{DOMAIN}/verifier/{cert_id}", qr)
    anonymous = app("births")
    v = anonymous.get(f"/api/public/certificates/{cert_id}").json()["data"]
    check("public verification through HTTPS, no sign-in",
          v["verdict"] == "valid" and v["clinic"]["name"] == "Centre de Santé Ibanda"
          and v["clinic"]["location"] == "Ville de Bukavu, Sud-Kivu", str(v)[:200])
    check("verification page served for the QR link", '<div id="root">' in anonymous.get(f"/verifier/{cert_id}").text)

    # ── Resilience ──────────────────────────────────────────────────────────────────
    before = sh("systemctl show -p MainPID --value bcs-births").stdout.strip()
    sh(f"kill -9 {before}")
    time.sleep(12)
    after = sh("systemctl show -p MainPID --value bcs-births").stdout.strip()
    check("a crashed API is restarted by systemd",
          after not in ("0", before) and births.get("/api/public/certificates/" + cert_id).status_code == 200)
    alerts = sh("grep bcs-births /opt/bcs/.run-logs/ops/alerts.log").stdout
    check("the crash raised an alert, and the restart a 'recovered' one",
          re.search(r"bcs-births failed.*\n.*bcs-births recovered", alerts), alerts[-300:])

    subprocess.run(["docker", "restart", CONTAINER], capture_output=True, check=True)
    check("after a reboot everything comes back and the health check passes", wait_healthy(),
          sh("journalctl -u bcs-job@healthcheck -n 15 --no-pager -o cat").stdout[-600:])
    births.headers.pop("Authorization", None)
    r = births.post("/api/auth/login", json={"username": "aline.furaha", "password": "Mama-na-mwana-55"})
    check("data kept across the reboot: nurse signs in again", r.status_code == 200 and r.json()["data"].get("accessToken"))

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
