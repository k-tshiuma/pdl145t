"""Password hashing and token issuing."""
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from pwdlib.hashers.bcrypt import BcryptHasher

from . import config

# New hashes are Argon2id; bcrypt hashes migrated from the old Births login still verify
# and are replaced with Argon2id at the next successful login.
password_hasher = PasswordHash((Argon2Hasher(), BcryptHasher()))

# Verified against when the username does not exist, so both paths take similar time.
_DUMMY_HASH = password_hasher.hash(secrets.token_urlsafe(16))


def verify_password(password, stored_hash):
    """Returns (matches, replacement_hash_or_None)."""
    return password_hasher.verify_and_update(password, stored_hash)


def burn_password_check(password):
    password_hasher.verify(password, _DUMMY_HASH)


def issue_access_token(account):
    now = datetime.now(timezone.utc)
    claims = {
        "iss": config.JWT_ISSUER,
        "aud": config.JWT_AUDIENCE,
        "sub": str(account.id),
        "typ": account.type.lower(),
        "role": account.role,
        "username": account.username,
        "name": f"{account.first_name} {account.last_name}".strip(),
        "clinic_id": str(account.clinic_id) if account.clinic_id else None,
        "area_id": account.area_id,
        "province_id": str(account.province_id) if account.province_id else None,
        "perm_v": account.perm_version,
        "iat": now,
        "exp": now + timedelta(seconds=config.ACCESS_TOKEN_TTL),
        "jti": str(uuid.uuid4()),
    }
    return jwt.encode(claims, config.JWT_PRIVATE_KEY, algorithm="RS256")


def decode_access_token(token):
    return jwt.decode(token, config.JWT_PUBLIC_KEY, algorithms=["RS256"],
                      audience=config.JWT_AUDIENCE, issuer=config.JWT_ISSUER)


def new_refresh_token():
    """Returns (raw token for the cookie, hash to store)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_refresh_token(raw)


def hash_refresh_token(raw):
    return hashlib.sha256(raw.encode()).hexdigest()
