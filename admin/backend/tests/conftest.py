"""Tests run against the development PostgreSQL database (deploy/docker-compose.yml).

Accounts are named `pytest.*` and clinics `PYTEST *`; everything they create is removed
after each test. Audit events stay, by design (the table is append-only).
"""
import os
import sys
import uuid
from pathlib import Path

import bcrypt
import psycopg
import pytest

os.environ.setdefault("LOGIN_RATE_LIMIT", "1000 per minute")
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASSWORD = "Correct-horse-42"


@pytest.fixture
def client():
    # https so the Secure refresh cookie is sent back.
    with TestClient(app, base_url="https://testserver") as c:
        yield c


@pytest.fixture
def owner():
    with psycopg.connect(bcs_db.conninfo(), autocommit=True) as conn:
        yield conn


def _cleanup(conn):
    staff = "SELECT id FROM personnel.staff WHERE username LIKE 'pytest.%%'"
    admins = "SELECT id FROM admin.admins WHERE username LIKE 'pytest.%%'"
    conn.execute(f"DELETE FROM admin.refresh_tokens WHERE account_id IN ({staff}) OR account_id IN ({admins})")
    conn.execute(f"DELETE FROM personnel.staff_assignments WHERE staff_id IN ({staff}) "
                 "OR clinic_id IN (SELECT id FROM clinics.clinics WHERE name LIKE 'PYTEST %%')")
    conn.execute("DELETE FROM personnel.staff WHERE username LIKE 'pytest.%%'")
    conn.execute("DELETE FROM clinics.clinics WHERE name LIKE 'PYTEST %%'")
    # Admins created by other test admins first, so created_by references resolve.
    conn.execute(f"DELETE FROM admin.admins WHERE created_by IN ({admins})")
    conn.execute("DELETE FROM admin.admins WHERE username LIKE 'pytest.%%'")


@pytest.fixture(autouse=True)
def clean_test_data():
    yield
    with psycopg.connect(bcs_db.conninfo(), autocommit=True) as conn:
        _cleanup(conn)


@pytest.fixture
def make_account(owner):
    def make(kind="NURSE", status="ACTIVE", assign=True, password=PASSWORD, must_change=False,
             scope_province=None, scope_area=None, clinic_id=None):
        username = f"pytest.{kind.lower()}.{uuid.uuid4().hex[:8]}"
        pw_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(4)).decode()
        if kind in ("SUPER_ADMIN", "ADMIN", "AUDITOR"):
            account_id = owner.execute(
                "INSERT INTO admin.admins (first_name, last_name, username, password_hash, role, status, "
                "must_change_password, scope_province_id, scope_area_id) "
                "VALUES ('Py', 'Test', %s, %s, %s, %s, %s, %s, %s) RETURNING id",
                (username, pw_hash, kind, status, must_change, scope_province, scope_area)).fetchone()[0]
        else:
            account_id = owner.execute(
                "INSERT INTO personnel.staff (first_name, last_name, username, password_hash, category, status, "
                "must_change_password) VALUES ('Py', 'Test', %s, %s, %s, %s, %s) RETURNING id",
                (username, pw_hash, kind, status, must_change)).fetchone()[0]
            if assign:
                clinic = clinic_id or owner.execute("SELECT id FROM clinics.clinics ORDER BY name LIMIT 1").fetchone()[0]
                owner.execute("INSERT INTO personnel.staff_assignments (staff_id, clinic_id) VALUES (%s, %s)",
                              (account_id, clinic))
        return username, account_id

    return make


@pytest.fixture
def admin_client(client, make_account):
    """Returns a function giving an authenticated client for a new admin of the given role/scope."""
    def make(role="SUPER_ADMIN", **scope):
        username, admin_id = make_account(role, **scope)
        c = TestClient(app, base_url="https://testserver")
        r = c.post("/api/auth/login", json={"username": username, "password": PASSWORD})
        assert r.status_code == 200, r.text
        c.headers["Authorization"] = f"Bearer {r.json()['data']['accessToken']}"
        c.admin_id, c.username = str(admin_id), username
        return c

    return make
