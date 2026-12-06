import pytest
from fastapi.testclient import TestClient

from app.main import app
from conftest import PASSWORD


def province(owner, name):
    return str(owner.execute("SELECT id FROM clinics.provinces WHERE name = %s", (name,)).fetchone()[0])


def clinic_payload(name="PYTEST Centre", area="ks01c1", **extra):
    return {"name": name, "area_id": area, "code": None, **extra}


def staff_payload(username, clinic_id=None, area_id=None, category="NURSE", **extra):
    body = {"first_name": "Amina", "last_name": "Test", "national_id": f"NIN-{username}",
            "service_number": f"SRV-{username}", "category": category, "username": username, **extra}
    if clinic_id:
        body["clinic_id"] = clinic_id
    if area_id:
        body["area_id"] = area_id
    return body


@pytest.fixture
def kinshasa_clinic(admin_client):
    sup = admin_client("SUPER_ADMIN")
    r = sup.post("/api/admin/clinics", json=clinic_payload("PYTEST Kin", "ks01c1"))
    assert r.status_code == 201, r.text
    return r.json()["data"]["id"]


# ── Access control ──────────────────────────────────────────────────────────────

def test_admin_api_requires_admin_token(client, make_account):
    assert client.get("/api/admin/clinics").status_code == 401
    username, _ = make_account("NURSE")
    token = client.post("/api/auth/login", json={"username": username, "password": PASSWORD}).json()["data"]["accessToken"]
    r = client.get("/api/admin/clinics", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403


@pytest.mark.parametrize("role,method,path,expected", [
    ("AUDITOR", "post", "/api/admin/clinics", 403),
    ("AUDITOR", "get", "/api/admin/admins", 200),
    ("ADMIN", "get", "/api/admin/admins", 403),
    ("ADMIN", "post", "/api/admin/admins", 403),
    ("ADMIN", "get", "/api/admin/audit/verify", 403),
    ("AUDITOR", "get", "/api/admin/audit/verify", 200),
])
def test_role_matrix(admin_client, role, method, path, expected):
    c = admin_client(role)
    body = {} if method == "post" else None
    r = c.request(method, path, json=body)
    assert r.status_code == expected, r.text


def test_deactivated_admin_is_refused_immediately(admin_client, owner):
    c = admin_client("ADMIN")
    assert c.get("/api/admin/me").status_code == 200
    owner.execute("UPDATE admin.admins SET status = 'INACTIVE' WHERE id = %s", (c.admin_id,))
    assert c.get("/api/admin/me").status_code == 401


# ── Clinics ─────────────────────────────────────────────────────────────────────

def test_scoped_admin_creates_only_inside_scope(admin_client, owner):
    kin = admin_client("ADMIN", scope_province=province(owner, "Kinshasa"))
    assert kin.post("/api/admin/clinics", json=clinic_payload("PYTEST In scope", "ks01c1")).status_code == 201
    r = kin.post("/api/admin/clinics", json=clinic_payload("PYTEST Out of scope", "v-bukavu"))
    assert r.status_code == 403
    names = {c["name"] for c in kin.get("/api/admin/clinics?limit=200").json()["data"]["data"]}
    assert "PYTEST In scope" in names
    assert not any("Bukavu" in n for n in names)


def test_area_scoped_admin_sees_only_its_area(admin_client):
    bukavu = admin_client("ADMIN", scope_area="v-bukavu")
    clinics = bukavu.get("/api/admin/clinics").json()["data"]["data"]
    assert clinics and all(c["area_id"] == "v-bukavu" for c in clinics)


def test_clinic_update_deactivate_and_delete_rules(admin_client, kinshasa_clinic):
    adm = admin_client("ADMIN")
    r = adm.patch(f"/api/admin/clinics/{kinshasa_clinic}", json={"phone": "+243 81 000 0000"})
    assert r.status_code == 200 and r.json()["data"]["phone"] == "+243 81 000 0000"
    assert adm.post(f"/api/admin/clinics/{kinshasa_clinic}/deactivate").json()["data"]["status"] == "INACTIVE"
    assert adm.delete(f"/api/admin/clinics/{kinshasa_clinic}").status_code == 403  # super admin only
    sup = admin_client("SUPER_ADMIN")
    assert sup.delete(f"/api/admin/clinics/{kinshasa_clinic}").status_code == 200


def test_clinic_in_use_cannot_be_deleted(admin_client, owner):
    used = str(owner.execute("SELECT health_center_id FROM family.births LIMIT 1").fetchone()[0])
    r = admin_client("SUPER_ADMIN").delete(f"/api/admin/clinics/{used}")
    assert r.status_code == 409 and "Désactivez" in r.json()["error"]["message"]


def test_clinic_time_zone_follows_province_unless_chosen(admin_client):
    sup = admin_client("SUPER_ADMIN")
    bukavu = sup.post("/api/admin/clinics", json=clinic_payload("PYTEST Fuseau", "v-bukavu")).json()["data"]
    assert bukavu["timezone"] == "Africa/Lubumbashi"  # Sud-Kivu: UTC+2
    chosen = sup.post("/api/admin/clinics", json=clinic_payload("PYTEST Fuseau choisi", "v-bukavu",
                                                                 timezone="Africa/Kinshasa")).json()["data"]
    assert chosen["timezone"] == "Africa/Kinshasa"
    # Moved to Kinshasa without choosing a zone: the new province's zone.
    moved = sup.patch(f"/api/admin/clinics/{bukavu['id']}", json={"area_id": "ks01c1"}).json()["data"]
    assert moved["timezone"] == "Africa/Kinshasa"
    assert sup.patch(f"/api/admin/clinics/{bukavu['id']}", json={"timezone": "Africa/Lubumbashi"}).json()["data"]["timezone"] \
        == "Africa/Lubumbashi"
    assert sup.post("/api/admin/clinics", json=clinic_payload(timezone="Europe/Paris")).status_code == 400


def test_unknown_fields_and_bad_area_rejected(admin_client):
    sup = admin_client("SUPER_ADMIN")
    assert sup.post("/api/admin/clinics", json={**clinic_payload(), "status": "ACTIVE"}).status_code == 400
    assert sup.post("/api/admin/clinics", json=clinic_payload(area="nowhere")).status_code == 404


# ── Staff and first login ───────────────────────────────────────────────────────

def test_new_staff_must_change_one_time_password(admin_client, client, kinshasa_clinic):
    sup = admin_client("SUPER_ADMIN")
    r = sup.post("/api/admin/staff", json=staff_payload("pytest.newnurse", kinshasa_clinic))
    assert r.status_code == 201, r.text
    one_time = r.json()["oneTimePassword"]
    assert len(one_time) == 14 and r.json()["data"]["must_change_password"] is True

    login = client.post("/api/auth/login", json={"username": "pytest.newnurse", "password": one_time})
    assert login.status_code == 200 and login.json()["data"] == {**login.json()["data"], "passwordChangeRequired": True}
    assert "accessToken" not in login.json()["data"] and "set-cookie" not in login.headers

    weak = client.post("/api/auth/change-password", json={"username": "pytest.newnurse", "currentPassword": one_time,
                                                          "newPassword": "short"})
    assert weak.status_code == 400
    changed = client.post("/api/auth/change-password", json={"username": "pytest.newnurse",
                                                             "currentPassword": one_time, "newPassword": "Mbote-na-bino-77"})
    assert changed.status_code == 200 and changed.json()["data"]["accessToken"]
    assert client.post("/api/auth/login", json={"username": "pytest.newnurse",
                                                "password": "Mbote-na-bino-77"}).json()["data"]["accessToken"]


def test_staff_validation_rules(admin_client, kinshasa_clinic):
    sup = admin_client("SUPER_ADMIN")
    assert sup.post("/api/admin/staff", json=staff_payload("pytest.reg1", kinshasa_clinic,
                                                           category="CIVIL_REGISTRAR")).status_code == 400
    assert sup.post("/api/admin/staff", json=staff_payload("pytest.reg2", area_id="ks01c1",
                                                           category="CIVIL_REGISTRAR")).status_code == 201
    assert sup.post("/api/admin/staff", json=staff_payload("pytest.nurse9", kinshasa_clinic)).status_code == 201
    dup = sup.post("/api/admin/staff", json=staff_payload("pytest.nurse9", kinshasa_clinic,
                                                          national_id="other", service_number="other"))
    assert dup.status_code == 409 and "nom d'utilisateur" in dup.json()["error"]["message"]
    clash = sup.post("/api/admin/staff", json=staff_payload(sup.username, kinshasa_clinic))
    assert clash.status_code == 409


def test_reassignment_keeps_history_and_ends_sessions(admin_client, client, make_account, owner, kinshasa_clinic):
    username, staff_id = make_account("NURSE")
    client.post("/api/auth/login", json={"username": username, "password": PASSWORD})
    sup = admin_client("SUPER_ADMIN")
    r = sup.post(f"/api/admin/staff/{staff_id}/assignment", json={"clinic_id": kinshasa_clinic})
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["clinic_id"] == kinshasa_clinic and len(data["assignments"]) == 2
    assert client.post("/api/auth/refresh").status_code == 401
    again = sup.post(f"/api/admin/staff/{staff_id}/assignment", json={"clinic_id": kinshasa_clinic})
    assert again.status_code == 400


def test_scoped_admin_cannot_touch_staff_outside_scope(admin_client, owner):
    agent = str(owner.execute("SELECT id FROM personnel.staff WHERE username = 'agent.test'").fetchone()[0])
    bukavu = admin_client("ADMIN", scope_area="v-bukavu")
    assert bukavu.get(f"/api/admin/staff/{agent}").status_code == 404
    assert bukavu.post(f"/api/admin/staff/{agent}/deactivate").status_code == 404


def test_deactivate_reset_unlock_and_delete_staff(admin_client, client, make_account, owner):
    username, staff_id = make_account("NURSE")
    client.post("/api/auth/login", json={"username": username, "password": PASSWORD})
    sup = admin_client("SUPER_ADMIN")
    assert sup.post(f"/api/admin/staff/{staff_id}/deactivate").json()["data"]["status"] == "INACTIVE"
    assert client.post("/api/auth/refresh").status_code == 401
    sup.post(f"/api/admin/staff/{staff_id}/activate")

    owner.execute("UPDATE personnel.staff SET locked_until = now() + interval '1 hour' WHERE id = %s", (staff_id,))
    assert sup.get(f"/api/admin/staff/{staff_id}").json()["data"]["locked"] is True
    assert sup.post(f"/api/admin/staff/{staff_id}/unlock").json()["data"]["locked"] is False

    reset = sup.post(f"/api/admin/staff/{staff_id}/reset-password")
    one_time = reset.json()["oneTimePassword"]
    assert client.post("/api/auth/login", json={"username": username, "password": PASSWORD}).status_code == 401
    assert client.post("/api/auth/login", json={"username": username,
                                                "password": one_time}).json()["data"]["passwordChangeRequired"]

    assert admin_client("ADMIN").delete(f"/api/admin/staff/{staff_id}").status_code == 403
    assert sup.delete(f"/api/admin/staff/{staff_id}").status_code == 200


def test_staff_who_registered_births_cannot_be_deleted(admin_client, owner):
    agent = str(owner.execute("SELECT id FROM personnel.staff WHERE username = 'agent.test'").fetchone()[0])
    r = admin_client("SUPER_ADMIN").delete(f"/api/admin/staff/{agent}")
    assert r.status_code == 409


def test_inactive_clinic_blocks_its_staff(admin_client, client, make_account, kinshasa_clinic):
    username, _ = make_account("NURSE", clinic_id=kinshasa_clinic)
    admin_client("SUPER_ADMIN").post(f"/api/admin/clinics/{kinshasa_clinic}/deactivate")
    r = client.post("/api/auth/login", json={"username": username, "password": PASSWORD})
    assert r.status_code == 403 and "centre" in r.json()["error"]["message"]


# ── Admin accounts ──────────────────────────────────────────────────────────────

def test_super_admin_manages_admins(admin_client, owner, client):
    sup = admin_client("SUPER_ADMIN")
    kin = province(owner, "Kinshasa")
    r = sup.post("/api/admin/admins", json={"first_name": "Pierre", "last_name": "Test", "national_id": "NIN-adm",
                                            "service_number": "SRV-adm", "username": "pytest.newadmin",
                                            "role": "ADMIN", "scope_province_id": kin})
    assert r.status_code == 201, r.text
    new_id, one_time = r.json()["data"]["id"], r.json()["oneTimePassword"]

    bad = sup.post("/api/admin/admins", json={"first_name": "X", "last_name": "Y", "national_id": "NIN-x",
                                              "service_number": "SRV-x", "username": "pytest.badscope",
                                              "role": "AUDITOR", "scope_area_id": "ks01c1"})
    assert bad.status_code == 400

    login = client.post("/api/auth/change-password", json={"username": "pytest.newadmin", "currentPassword": one_time,
                                                           "newPassword": "Kinshasa-la-belle-9"})
    new_admin = TestClient(app, base_url="https://testserver")
    new_admin.headers["Authorization"] = f"Bearer {login.json()['data']['accessToken']}"
    assert new_admin.get("/api/admin/me").json()["data"]["scopeProvinceId"] == kin

    changed = sup.put(f"/api/admin/admins/{new_id}/role", json={"role": "AUDITOR"})
    assert changed.status_code == 200 and changed.json()["data"]["role"] == "AUDITOR"
    assert new_admin.get("/api/admin/me").status_code == 401  # old token no longer valid


def test_super_admin_cannot_act_on_itself(admin_client):
    sup = admin_client("SUPER_ADMIN")
    assert sup.post(f"/api/admin/admins/{sup.admin_id}/deactivate").status_code == 400
    assert sup.delete(f"/api/admin/admins/{sup.admin_id}").status_code == 400
    assert sup.put(f"/api/admin/admins/{sup.admin_id}/role", json={"role": "ADMIN"}).status_code == 400


# ── Audit ───────────────────────────────────────────────────────────────────────

def test_audit_visibility_and_contents(admin_client):
    adm = admin_client("ADMIN")
    created = adm.post("/api/admin/clinics", json=clinic_payload("PYTEST Audited")).json()["data"]["id"]
    own = adm.get("/api/admin/audit?limit=200").json()["data"]["data"]
    assert own and all(e["actor_id"] == adm.admin_id for e in own)
    assert any(e["action"] == "CLINIC_CREATED" and e["entity_id"] == created for e in own)

    auditor = admin_client("AUDITOR")
    events = auditor.get(f"/api/admin/audit?entity_id={created}").json()["data"]["data"]
    assert [e["action"] for e in events] == ["CLINIC_CREATED"]
    verify = auditor.get("/api/admin/audit/verify").json()["data"]
    assert verify["intact"] is True and verify["events"] > 0


def test_audit_never_stores_passwords(admin_client, owner, kinshasa_clinic):
    sup = admin_client("SUPER_ADMIN")
    sid = sup.post("/api/admin/staff", json=staff_payload("pytest.secret", kinshasa_clinic)).json()["data"]["id"]
    sup.post(f"/api/admin/staff/{sid}/reset-password")
    rows = owner.execute("SELECT coalesce(old_values::text, '') || coalesce(new_values::text, '') "
                         "FROM audit.events WHERE entity_id = %s", (sid,)).fetchall()
    assert rows and not any("password" in r[0] or "$argon2" in r[0] for r in rows)


def test_blank_form_fields_are_accepted_as_empty(admin_client, owner):
    agent = str(owner.execute("SELECT id FROM personnel.staff WHERE username = 'agent.test'").fetchone()[0])
    r = admin_client("SUPER_ADMIN").patch(f"/api/admin/staff/{agent}", json={"national_id": "", "post_name": " "})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["national_id"] is None
