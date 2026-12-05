"""Settings for the Administration service, read from the environment.

deploy/.env supplies the database password; admin/backend/.env (optional, git-ignored)
can override anything else.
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


DATABASE_URL = os.environ.get("ADMIN_DATABASE_URL") or (
    f"postgresql+psycopg://bcs_admin:{_require('BCS_ADMIN_PASSWORD')}"
    f"@{os.environ.get('BCS_PG_HOST', '127.0.0.1')}:{os.environ.get('BCS_PG_PORT', '5432')}"
    f"/{os.environ.get('BCS_PG_DB', 'bcs')}"
)

KEY_DIR = ROOT / "deploy" / "keys"
JWT_PRIVATE_KEY = Path(os.environ.get("JWT_PRIVATE_KEY_PATH", KEY_DIR / "jwt_private.pem")).read_bytes()
JWT_PUBLIC_KEY = Path(os.environ.get("JWT_PUBLIC_KEY_PATH", KEY_DIR / "jwt_public.pem")).read_bytes()
JWT_ISSUER = "bcs-auth"
JWT_AUDIENCE = "bcs"

ACCESS_TOKEN_TTL = int(os.environ.get("ACCESS_TOKEN_TTL", "900"))      # 15 minutes
REFRESH_TOKEN_TTL = int(os.environ.get("REFRESH_TOKEN_TTL", "28800"))  # 8 hours: one work shift
REFRESH_COOKIE = "bcs_refresh"
REFRESH_COOKIE_PATH = "/api/auth"
REFRESH_COOKIE_SECURE = os.environ.get("REFRESH_COOKIE_SECURE", "true").lower() != "false"

# Same values as the previous Births login.
MAX_FAILED_ATTEMPTS = 5
LOCK_MINUTES = 30
LOGIN_RATE_LIMIT = os.environ.get("LOGIN_RATE_LIMIT", "10 per 15 minutes")
