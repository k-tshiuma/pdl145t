"""Tests run against the development PostgreSQL database, freshly migrated:
run `database/etl/migrate_sqlite.py --reset` first (some tests expect exact counts, and
other test suites such as tests/e2e/phase7_sync.py add births).

Tokens are minted with the development private key (deploy/keys), so the Statistics
service is tested on its own. Extra rows are inserted through the schema-owner
connection and removed after each test.
"""
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
import psycopg
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402

from app.main import app  # noqa: E402

PRIVATE_KEY = (ROOT / "deploy" / "keys" / "jwt_private.pem").read_bytes()


def token(typ="admin", role="SUPER_ADMIN", province_id=None, area_id=None, expired=False, **extra):
    now = datetime.now(timezone.utc) - (timedelta(hours=1) if expired else timedelta())
    claims = {"iss": "bcs-auth", "aud": "bcs", "sub": str(uuid.uuid4()), "typ": typ, "role": role,
              "username": f"pytest.{role.lower()}", "province_id": province_id, "area_id": area_id,
              "clinic_id": None, "perm_v": 1, "iat": now, "exp": now + timedelta(minutes=15), **extra}
    return jwt.encode(claims, PRIVATE_KEY, algorithm="RS256")


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def as_role(client):
    """Returns a function giving request headers for a viewer with the given role and zone."""
    def make(**kwargs):
        return {"Authorization": f"Bearer {token(**kwargs)}"}
    return make


@pytest.fixture
def owner():
    with psycopg.connect(bcs_db.conninfo(), autocommit=True) as conn:
        yield conn


@pytest.fixture
def geo(owner):
    def province(name):
        return str(owner.execute("SELECT id FROM clinics.provinces WHERE name = %s", (name,)).fetchone()[0])
    return {"kinshasa": province("Kinshasa"), "sud_kivu": province("Sud-Kivu"), "nord_kivu": province("Nord-Kivu")}


@pytest.fixture
def bukavu_data(owner):
    """Adds, in Sud-Kivu: a mother living in Bukavu, a father known only by province, one validated
    birth (girl) and one draft birth at the Bukavu clinic. Removed afterwards."""
    clinic = owner.execute("SELECT id FROM clinics.clinics WHERE area_id = 'v-bukavu'").fetchone()[0]
    staff = owner.execute("SELECT id FROM personnel.staff WHERE username = 'agent.test'").fetchone()[0]
    sk = owner.execute("SELECT id FROM clinics.provinces WHERE name = 'Sud-Kivu'").fetchone()[0]
    ids = {k: str(uuid.uuid4()) for k in ("mother", "father", "child", "draft_child", "birth", "draft")}
    owner.execute("INSERT INTO family.parents (id, first_names, last_name, gender, birth_date, territory_id) "
                  "VALUES (%s, 'PYTEST', 'Mere', 'F', '1990-06-01', 'v-bukavu')", (ids["mother"],))
    owner.execute("INSERT INTO family.parents (id, first_names, last_name, gender, birth_date, province_id) "
                  "VALUES (%s, 'PYTEST', 'Pere', 'M', NULL, %s)", (ids["father"], sk))
    for child, birth, status in ((ids["child"], ids["birth"], "VALIDATED"), (ids["draft_child"], ids["draft"], "DRAFT")):
        owner.execute("INSERT INTO family.children (id, first_names, last_name, birth_datetime, gender, mother_id) "
                      "VALUES (%s, 'PYTEST', 'Enfant', now() - interval '1 day', 'F', %s)", (child, ids["mother"]))
        owner.execute("INSERT INTO family.births (id, child_id, health_center_id, registered_by, status) "
                      "VALUES (%s, %s, %s, %s, %s)", (birth, child, clinic, staff, status))
    yield ids
    owner.execute("DELETE FROM family.births WHERE id IN (%s, %s)", (ids["birth"], ids["draft"]))
    owner.execute("DELETE FROM family.children WHERE id IN (%s, %s)", (ids["child"], ids["draft_child"]))
    owner.execute("DELETE FROM family.parents WHERE id IN (%s, %s)", (ids["mother"], ids["father"]))
