"""Settings for the Statistics service, read from the environment.

deploy/.env supplies the database password; statistics/backend/.env (optional,
git-ignored) can override anything else.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
load_dotenv(ROOT / "deploy" / ".env")


def _require(var):
    value = os.environ.get(var)
    if not value:
        raise RuntimeError(f"{var} is not set (see deploy/.env.example)")
    return value


# bcs_stats can read only the de-identified family.v_stats_* views and the geography views.
DATABASE_URL = os.environ.get("STATS_DATABASE_URL") or (
    f"postgresql+psycopg://bcs_stats:{_require('BCS_STATS_PASSWORD')}"
    f"@{os.environ.get('BCS_PG_HOST', '127.0.0.1')}:{os.environ.get('BCS_PG_PORT', '5432')}"
    f"/{os.environ.get('BCS_PG_DB', 'bcs')}"
)

# Tokens are issued by the Administration service; Statistics only verifies them.
JWT_PUBLIC_KEY = Path(os.environ.get("JWT_PUBLIC_KEY_PATH", ROOT / "deploy" / "keys" / "jwt_public.pem")).read_bytes()
JWT_ISSUER = "bcs-auth"
JWT_AUDIENCE = "bcs"

# Who may see statistics (decisions 0001 and 0003). Admin roles come from admin accounts,
# DOCTOR from staff accounts; a doctor sees their clinic's province only.
ADMIN_ROLES = {"SUPER_ADMIN", "ADMIN", "AUDITOR"}
STAFF_ROLES = {"DOCTOR"}
