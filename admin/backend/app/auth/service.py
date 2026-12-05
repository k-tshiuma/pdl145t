"""Login, refresh-token rotation and logout for admins and staff.

Each function takes a SQLAlchemy connection and commits its own writes, including on
failure paths (failed-attempt counters, lockouts, revocations and audit events must
persist even though the request is refused).
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import text

from .. import audit, config, passwords, security
from ..errors import ApiError


class AuthError(ApiError):
    pass


def _unauthorized(message="Identifiants incorrects"):
    return AuthError(401, "AUTHENTICATION_ERROR", message)


@dataclass
class Account:
    type: str  # 'ADMIN' or 'STAFF'
    id: str
    username: str
    first_name: str
    last_name: str
    role: str
    status: str
    password_hash: str
    failed_login_attempts: int
    locked_until: Optional[datetime]
    must_change_password: bool
    perm_version: int
    clinic_id: Optional[str]
    area_id: Optional[str]
    province_id: Optional[str]
    clinic_status: Optional[str] = None

    @property
    def table(self):
        return "admin.admins" if self.type == "ADMIN" else "personnel.staff"

    def public(self):
        """User object returned to the frontends (same field names as the old Births login)."""
        return {
            "id": str(self.id), "username": self.username, "firstName": self.first_name,
            "lastName": self.last_name, "roleName": self.role, "accountType": self.type,
            "healthCenterId": str(self.clinic_id) if self.clinic_id else None,
            "territoryId": self.area_id,
            "provinceId": str(self.province_id) if self.province_id else None,
        }


_ADMIN_SELECT = """
    SELECT 'ADMIN' AS type, a.id, a.username, a.first_name, a.last_name, a.role, a.status,
           a.password_hash, a.failed_login_attempts, a.locked_until, a.must_change_password, a.perm_version,
           NULL::uuid AS clinic_id, a.scope_area_id AS area_id,
           coalesce(a.scope_province_id, ar.province_id) AS province_id, NULL AS clinic_status
    FROM admin.admins a LEFT JOIN clinics.areas ar ON ar.id = a.scope_area_id
"""
_STAFF_SELECT = """
    SELECT 'STAFF' AS type, s.id, s.username, s.first_name, s.last_name, s.category AS role, s.status,
           s.password_hash, s.failed_login_attempts, s.locked_until, s.must_change_password, s.perm_version,
           asg.clinic_id, coalesce(asg.area_id, c.area_id) AS area_id, ar.province_id, c.status AS clinic_status
    FROM personnel.staff s
    LEFT JOIN personnel.staff_assignments asg ON asg.staff_id = s.id AND asg.ends_on IS NULL
    LEFT JOIN clinics.clinics c ON c.id = asg.clinic_id
    LEFT JOIN clinics.areas ar ON ar.id = coalesce(asg.area_id, c.area_id)
"""


def find_by_username(conn, username):
    for select in (_ADMIN_SELECT + " WHERE lower(a.username) = lower(:u)",
                   _STAFF_SELECT + " WHERE lower(s.username) = lower(:u)"):
        row = conn.execute(text(select), {"u": username}).mappings().first()
        if row:
            return Account(**row)
    return None


def find_by_id(conn, account_type, account_id):
    select = (_ADMIN_SELECT + " WHERE a.id = :id") if account_type == "ADMIN" else (_STAFF_SELECT + " WHERE s.id = :id")
    row = conn.execute(text(select), {"id": account_id}).mappings().first()
    return Account(**row) if row else None


def _now():
    return datetime.now(timezone.utc)


def _check_usable(account):
    """Raises if an account that proved its identity still may not get a session."""
    if account.status != "ACTIVE":
        raise _unauthorized("Compte désactivé — contactez votre administrateur")
    if account.type == "STAFF" and not (account.clinic_id or account.area_id):
        raise AuthError(403, "AUTHORIZATION_ERROR", "Aucune affectation active — contactez votre administrateur")
    if account.clinic_status == "INACTIVE":
        raise AuthError(403, "AUTHORIZATION_ERROR", "Votre centre de santé est désactivé — contactez votre administrateur")


def _issue_refresh(conn, account, expires_at, ip, user_agent):
    raw, token_hash = security.new_refresh_token()
    token_id = conn.execute(text("""
        INSERT INTO admin.refresh_tokens (account_type, account_id, token_hash, expires_at, ip_address, user_agent)
        VALUES (:t, :a, :h, :e, :ip, :ua) RETURNING id
    """), {"t": account.type, "a": account.id, "h": token_hash, "e": expires_at, "ip": ip, "ua": user_agent}).scalar_one()
    return raw, token_id, expires_at


def _revoke_all(conn, account_type, account_id):
    conn.execute(text("""
        UPDATE admin.refresh_tokens SET revoked_at = now()
        WHERE account_type = :t AND account_id = :a AND revoked_at IS NULL
    """), {"t": account_type, "a": account_id})


def _authenticate(conn, username, password, ctx):
    """Checks credentials, lockout and account state; returns (account, replacement_hash).

    Records failures (counters, lockout, audit) and commits them before raising.
    """
    account = find_by_username(conn, username)
    if account is None:
        security.burn_password_check(password)
        audit.record(conn, "LOGIN_FAILED", username=username, result="FAILURE", error="unknown username", **ctx)
        conn.commit()
        raise _unauthorized()

    if account.locked_until and account.locked_until > _now():
        audit.record(conn, "LOGIN_FAILED", account=account, result="FAILURE", error="account locked", **ctx)
        conn.commit()
        raise AuthError(423, "ACCOUNT_LOCKED", f"Compte verrouillé jusqu'à {account.locked_until.isoformat()}")

    ok, new_hash = security.verify_password(password, account.password_hash)
    if not ok:
        attempts = account.failed_login_attempts + 1
        if attempts >= config.MAX_FAILED_ATTEMPTS:
            until = _now() + timedelta(minutes=config.LOCK_MINUTES)
            conn.execute(text(f"UPDATE {account.table} SET failed_login_attempts = 0, locked_until = :u WHERE id = :id"),
                         {"u": until, "id": account.id})
            audit.record(conn, "ACCOUNT_LOCKED", account=account, **ctx)
            conn.commit()
            raise AuthError(423, "ACCOUNT_LOCKED", f"Compte verrouillé jusqu'à {until.isoformat()}")
        conn.execute(text(f"UPDATE {account.table} SET failed_login_attempts = :n WHERE id = :id"),
                     {"n": attempts, "id": account.id})
        audit.record(conn, "LOGIN_FAILED", account=account, result="FAILURE", error="wrong password", **ctx)
        conn.commit()
        raise _unauthorized()

    try:
        _check_usable(account)
    except AuthError as e:
        audit.record(conn, "LOGIN_FAILED", account=account, result="FAILURE", error=e.message, **ctx)
        conn.commit()
        raise
    return account, new_hash


def login(conn, username, password, ip=None, user_agent=None):
    """Returns (account, access_token, refresh_raw, refresh_expires_at).

    An account that must change its password gets no tokens: the result is
    (account, None, None, None) and the client calls change_password next.
    """
    ctx = {"ip": ip, "user_agent": user_agent}
    account, new_hash = _authenticate(conn, username, password, ctx)
    if account.must_change_password:
        conn.execute(text(f"UPDATE {account.table} SET failed_login_attempts = 0, locked_until = NULL WHERE id = :id"),
                     {"id": account.id})
        audit.record(conn, "LOGIN_PASSWORD_CHANGE_REQUIRED", account=account, **ctx)
        conn.commit()
        return account, None, None, None

    conn.execute(text(f"""
        UPDATE {account.table}
        SET failed_login_attempts = 0, locked_until = NULL, last_login = now(),
            password_hash = coalesce(:h, password_hash), updated_at = CASE WHEN :h IS NULL THEN updated_at ELSE now() END
        WHERE id = :id
    """), {"h": new_hash, "id": account.id})
    raw, _, expires_at = _issue_refresh(conn, account, _now() + timedelta(seconds=config.REFRESH_TOKEN_TTL), ip, user_agent)
    audit.record(conn, "LOGIN", account=account, details={"password_rehashed": new_hash is not None}, **ctx)
    conn.commit()
    return account, security.issue_access_token(account), raw, expires_at


def change_password(conn, username, current_password, new_password, ip=None, user_agent=None):
    """Sets a new password after checking the current one, then logs the user in.

    Used at first login (one-time password) and by any user who wants to change it.
    Ends every existing session of the account. Returns the same tuple as login().
    """
    ctx = {"ip": ip, "user_agent": user_agent}
    account, _ = _authenticate(conn, username, current_password, ctx)
    passwords.check_policy(new_password, account.username)
    if new_password == current_password:
        raise AuthError(400, "VALIDATION_ERROR", "Le nouveau mot de passe doit être différent de l'actuel")
    conn.execute(text(f"""
        UPDATE {account.table}
        SET password_hash = :h, must_change_password = false, failed_login_attempts = 0,
            locked_until = NULL, last_login = now(), updated_at = now()
        WHERE id = :id
    """), {"h": security.password_hasher.hash(new_password), "id": account.id})
    _revoke_all(conn, account.type, account.id)
    account.must_change_password = False
    raw, _, expires_at = _issue_refresh(conn, account, _now() + timedelta(seconds=config.REFRESH_TOKEN_TTL),
                                        ip, user_agent)
    audit.record(conn, "PASSWORD_CHANGED", account=account, **ctx)
    conn.commit()
    return account, security.issue_access_token(account), raw, expires_at


def refresh(conn, raw, ip=None, user_agent=None):
    """Rotates the refresh token. Returns (account, access_token, new_raw, expires_at)."""
    if not raw:
        raise _unauthorized("Session expirée — veuillez vous reconnecter")
    token = conn.execute(text("SELECT * FROM admin.refresh_tokens WHERE token_hash = :h FOR UPDATE"),
                         {"h": security.hash_refresh_token(raw)}).mappings().first()
    if token is None:
        raise _unauthorized("Session expirée — veuillez vous reconnecter")

    account = find_by_id(conn, token["account_type"], token["account_id"])
    if token["revoked_at"] is not None:
        # A rotated-out token came back: assume it was stolen and end every session of the account.
        _revoke_all(conn, token["account_type"], token["account_id"])
        audit.record(conn, "REFRESH_TOKEN_REUSE", account=account, result="FAILURE",
                     error="revoked refresh token presented; all sessions revoked", ip=ip, user_agent=user_agent)
        conn.commit()
        raise _unauthorized("Session révoquée — veuillez vous reconnecter")
    if token["expires_at"] <= _now() or account is None:
        raise _unauthorized("Session expirée — veuillez vous reconnecter")
    try:
        if account.locked_until and account.locked_until > _now():
            raise _unauthorized("Compte verrouillé")
        _check_usable(account)
    except AuthError:
        _revoke_all(conn, account.type, account.id)
        conn.commit()
        raise

    # The new token keeps the original expiry: a session never outlives one shift.
    new_raw, new_id, expires_at = _issue_refresh(conn, account, token["expires_at"], ip, user_agent)
    conn.execute(text("UPDATE admin.refresh_tokens SET revoked_at = now(), replaced_by = :n WHERE id = :id"),
                 {"n": new_id, "id": token["id"]})
    conn.commit()
    return account, security.issue_access_token(account), new_raw, expires_at


def logout(conn, raw, ip=None, user_agent=None):
    if not raw:
        return
    token = conn.execute(text("""
        UPDATE admin.refresh_tokens SET revoked_at = coalesce(revoked_at, now())
        WHERE token_hash = :h RETURNING account_type, account_id
    """), {"h": security.hash_refresh_token(raw)}).mappings().first()
    if token:
        account = find_by_id(conn, token["account_type"], token["account_id"])
        audit.record(conn, "LOGOUT", account=account, ip=ip, user_agent=user_agent)
    conn.commit()
