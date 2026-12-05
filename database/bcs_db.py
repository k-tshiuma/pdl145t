"""Shared connection settings for the database tooling (migrations, ETL, verification).

Passwords come from deploy/.env (git-ignored); see deploy/.env.example.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / "deploy" / ".env")

HOST = os.environ.get("BCS_PG_HOST", "127.0.0.1")
PORT = os.environ.get("BCS_PG_PORT", "5432")
DBNAME = os.environ.get("BCS_PG_DB", "bcs")

# Login role -> (password variable, group role, search_path)
SERVICE_ROLES = {
    "bcs_admin": ("BCS_ADMIN_PASSWORD", "bcs_admin_svc", "admin, personnel, clinics"),
    "bcs_births": ("BCS_BIRTHS_PASSWORD", "bcs_births_svc", "family, clinics, personnel"),
    "bcs_stats": ("BCS_STATS_PASSWORD", "bcs_stats_svc", "family, clinics"),
}


def _require(var):
    value = os.environ.get(var)
    if not value:
        raise SystemExit(f"{var} is not set; copy deploy/.env.example to deploy/.env")
    return value


def url(role="bcs_owner", driver="postgresql+psycopg"):
    """SQLAlchemy URL for the schema owner or one of the service login roles."""
    var = "BCS_OWNER_PASSWORD" if role == "bcs_owner" else SERVICE_ROLES[role][0]
    return f"{driver}://{role}:{_require(var)}@{HOST}:{PORT}/{DBNAME}"


def conninfo(role="bcs_owner"):
    """psycopg connection string for the schema owner or a service login role."""
    return url(role, driver="postgresql")
