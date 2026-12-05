"""Tests run against the development PostgreSQL database (deploy/docker-compose.yml).

Each test creates throwaway accounts named `pytest.*` through the schema-owner
connection and removes them afterwards. Audit events they produce stay, by design.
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


@pytest.fixture
def make_account(owner):
    created = []

    def make(kind="NURSE", status="ACTIVE", assign=True, password=PASSWORD):
        username = f"pytest.{kind.lower()}.{uuid.uuid4().hex[:8]}"
        pw_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(4)).decode()
        if kind in ("SUPER_ADMIN", "ADMIN", "AUDITOR"):
            account_id = owner.execute(
                "INSERT INTO admin.admins (first_name, last_name, username, password_hash, role, status) "
                "VALUES ('Py', 'Test', %s, %s, %s, %s) RETURNING id", (username, pw_hash, kind, status)).fetchone()[0]
            created.append(("ADMIN", account_id))
        else:
            account_id = owner.execute(
                "INSERT INTO personnel.staff (first_name, last_name, username, password_hash, category, status) "
                "VALUES ('Py', 'Test', %s, %s, %s, %s) RETURNING id", (username, pw_hash, kind, status)).fetchone()[0]
            created.append(("STAFF", account_id))
            if assign:
                clinic = owner.execute("SELECT id FROM clinics.clinics ORDER BY name LIMIT 1").fetchone()[0]
                owner.execute("INSERT INTO personnel.staff_assignments (staff_id, clinic_id) VALUES (%s, %s)",
                              (account_id, clinic))
        return username, account_id

    yield make
    for account_type, account_id in created:
        owner.execute("DELETE FROM admin.refresh_tokens WHERE account_id = %s", (account_id,))
        if account_type == "ADMIN":
            owner.execute("DELETE FROM admin.admins WHERE id = %s", (account_id,))
        else:
            owner.execute("DELETE FROM personnel.staff_assignments WHERE staff_id = %s", (account_id,))
            owner.execute("DELETE FROM personnel.staff WHERE id = %s", (account_id,))
