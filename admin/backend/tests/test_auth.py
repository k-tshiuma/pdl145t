from datetime import datetime, timezone

from app import config, security
from conftest import PASSWORD


def login(client, username, password=PASSWORD):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def test_staff_login_issues_token_and_cookie(client, make_account, owner):
    username, staff_id = make_account("NURSE")
    r = login(client, username)
    assert r.status_code == 200
    body = r.json()["data"]
    claims = security.decode_access_token(body["accessToken"])
    clinic = owner.execute("SELECT clinic_id FROM personnel.staff_assignments WHERE staff_id = %s", (staff_id,)).fetchone()[0]
    assert claims["sub"] == str(staff_id) and claims["typ"] == "staff" and claims["role"] == "NURSE"
    assert claims["clinic_id"] == str(clinic) and claims["province_id"]
    assert claims["exp"] - claims["iat"] == config.ACCESS_TOKEN_TTL
    assert body["user"]["healthCenterId"] == str(clinic) and body["user"]["roleName"] == "NURSE"
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "Path=/api/auth" in cookie and "SameSite=strict" in cookie and "Secure" in cookie
    assert "refreshToken" not in body


def test_bcrypt_hash_is_upgraded_to_argon2(client, make_account, owner):
    username, staff_id = make_account()
    assert login(client, username).status_code == 200
    stored = owner.execute("SELECT password_hash FROM personnel.staff WHERE id = %s", (staff_id,)).fetchone()[0]
    assert stored.startswith("$argon2id$")
    assert login(client, username).status_code == 200


def test_admin_login(client, make_account):
    username, _ = make_account("ADMIN")
    r = login(client, username)
    assert r.status_code == 200
    claims = security.decode_access_token(r.json()["data"]["accessToken"])
    assert claims["typ"] == "admin" and claims["role"] == "ADMIN" and claims["clinic_id"] is None


def test_username_is_case_insensitive(client, make_account):
    username, _ = make_account()
    assert login(client, username.upper()).status_code == 200


def test_unknown_user_and_wrong_password_look_the_same(client, make_account):
    username, _ = make_account()
    a, b = login(client, "pytest.nobody"), login(client, username, "wrong")
    assert a.status_code == b.status_code == 401
    assert a.json()["error"] == b.json()["error"] == {"code": "AUTHENTICATION_ERROR", "message": "Identifiants incorrects"}


def test_account_locks_after_five_failures(client, make_account, owner):
    username, staff_id = make_account()
    statuses = [login(client, username, "wrong").status_code for _ in range(config.MAX_FAILED_ATTEMPTS)]
    assert statuses == [401] * (config.MAX_FAILED_ATTEMPTS - 1) + [423]
    r = login(client, username)  # correct password while locked
    assert r.status_code == 423 and r.json()["error"]["code"] == "ACCOUNT_LOCKED"
    locked_until = owner.execute("SELECT locked_until FROM personnel.staff WHERE id = %s", (staff_id,)).fetchone()[0]
    minutes = (locked_until - datetime.now(timezone.utc)).total_seconds() / 60
    assert config.LOCK_MINUTES - 1 < minutes <= config.LOCK_MINUTES


def test_inactive_and_unassigned_accounts_refused(client, make_account):
    inactive, _ = make_account(status="INACTIVE")
    unassigned, _ = make_account(assign=False)
    assert login(client, inactive).status_code == 401
    r = login(client, unassigned)
    assert r.status_code == 403 and r.json()["error"]["code"] == "AUTHORIZATION_ERROR"


def test_refresh_rotates_and_keeps_original_expiry(client, make_account, owner):
    username, staff_id = make_account()
    login(client, username)
    first = client.cookies.get(config.REFRESH_COOKIE)
    r = client.post("/api/auth/refresh")
    assert r.status_code == 200 and security.decode_access_token(r.json()["data"]["accessToken"])["role"] == "NURSE"
    second = client.cookies.get(config.REFRESH_COOKIE)
    assert second and second != first
    rows = owner.execute("SELECT revoked_at IS NOT NULL, replaced_by IS NOT NULL, expires_at FROM admin.refresh_tokens "
                         "WHERE account_id = %s ORDER BY issued_at", (staff_id,)).fetchall()
    assert [r[:2] for r in rows] == [(True, True), (False, False)]
    assert rows[0][2] == rows[1][2]


def test_reused_refresh_token_revokes_every_session(client, make_account, owner):
    username, staff_id = make_account()
    login(client, username)
    stolen = client.cookies.get(config.REFRESH_COOKIE)
    assert client.post("/api/auth/refresh").status_code == 200
    current = client.cookies.get(config.REFRESH_COOKIE)

    client.cookies.clear()
    client.cookies.set(config.REFRESH_COOKIE, stolen, domain="testserver.local", path="/api/auth")
    r = client.post("/api/auth/refresh")
    assert r.status_code == 401 and "révoquée" in r.json()["error"]["message"]
    client.cookies.clear()
    client.cookies.set(config.REFRESH_COOKIE, current, domain="testserver.local", path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401
    open_tokens = owner.execute("SELECT count(*) FROM admin.refresh_tokens WHERE account_id = %s AND revoked_at IS NULL",
                                (staff_id,)).fetchone()[0]
    assert open_tokens == 0


def test_logout_revokes_refresh_token(client, make_account):
    username, _ = make_account()
    login(client, username)
    token = client.cookies.get(config.REFRESH_COOKIE)
    assert client.post("/api/auth/logout").status_code == 200
    client.cookies.clear()
    client.cookies.set(config.REFRESH_COOKIE, token, domain="testserver.local", path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401


def test_deactivation_ends_refresh(client, make_account, owner):
    username, staff_id = make_account()
    login(client, username)
    owner.execute("UPDATE personnel.staff SET status = 'INACTIVE' WHERE id = %s", (staff_id,))
    assert client.post("/api/auth/refresh").status_code == 401


def test_me_requires_valid_token(client, make_account):
    username, _ = make_account()
    token = login(client, username).json()["data"]["accessToken"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()["data"]["username"] == username
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token[:-4]}AAAA"}).status_code == 401


def test_missing_fields_rejected(client):
    r = client.post("/api/auth/login", json={"username": "x"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_logins_are_audited(client, make_account, owner):
    username, staff_id = make_account()
    login(client, username, "wrong")
    login(client, username)
    actions = [r[0] for r in owner.execute(
        "SELECT action FROM audit.events WHERE actor_id = %s ORDER BY seq", (staff_id,)).fetchall()]
    assert actions == ["LOGIN_FAILED", "LOGIN"]
    assert owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None
