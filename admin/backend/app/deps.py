"""Request dependencies for the admin API: the signed-in admin and their scope."""
from dataclasses import dataclass
from typing import Optional

from fastapi import Depends, Request
from jwt import ExpiredSignatureError, InvalidTokenError
from sqlalchemy import text

from . import security
from .db import engine
from .errors import ApiError, forbidden


@dataclass
class Principal:
    id: str
    username: str
    role: str  # SUPER_ADMIN, ADMIN or AUDITOR
    scope_province_id: Optional[str]
    scope_area_id: Optional[str]
    ip: Optional[str]
    user_agent: Optional[str]

    # audit.record() reads these.
    type = "ADMIN"
    clinic_id = None

    @property
    def is_super(self):
        return self.role == "SUPER_ADMIN"

    @property
    def national(self):
        """Sees every clinic: super admins, auditors and admins without a geographic scope."""
        return self.role != "ADMIN" or not (self.scope_province_id or self.scope_area_id)


def current_admin(request: Request) -> Principal:
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise ApiError(401, "AUTHENTICATION_ERROR", "Token d'authentification manquant")
    try:
        claims = security.decode_access_token(header[7:])
    except ExpiredSignatureError:
        raise ApiError(401, "AUTHENTICATION_ERROR", "Session expirée — veuillez vous reconnecter")
    except InvalidTokenError:
        raise ApiError(401, "AUTHENTICATION_ERROR", "Token invalide")
    if claims.get("typ") != "admin":
        raise forbidden("Accès réservé aux administrateurs")

    # Re-read the account so a deactivation or role change applies at once, not at token expiry.
    with engine.connect() as conn:
        row = conn.execute(text("""
            SELECT id, username, role, status, perm_version, scope_province_id, scope_area_id
            FROM admin.admins WHERE id = :id
        """), {"id": claims["sub"]}).mappings().first()
    if row is None or row["status"] != "ACTIVE" or row["perm_version"] != claims.get("perm_v"):
        raise ApiError(401, "AUTHENTICATION_ERROR", "Session expirée — veuillez vous reconnecter")
    return Principal(
        id=str(row["id"]), username=row["username"], role=row["role"],
        scope_province_id=str(row["scope_province_id"]) if row["scope_province_id"] else None,
        scope_area_id=row["scope_area_id"],
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )


def require(*roles):
    """Dependency: the signed-in admin must have one of `roles`."""
    def check(p: Principal = Depends(current_admin)) -> Principal:
        if p.role not in roles:
            raise forbidden(f"Action réservée aux rôles : {', '.join(roles)}")
        return p
    return check


ANY_ADMIN = require("SUPER_ADMIN", "ADMIN", "AUDITOR")
EDITOR = require("SUPER_ADMIN", "ADMIN")
SUPER = require("SUPER_ADMIN")
SUPER_OR_AUDITOR = require("SUPER_ADMIN", "AUDITOR")


def area_scope_sql(p: Principal, area_column):
    """SQL condition and params limiting rows to the admin's geographic scope.

    `area_column` is an expression giving the row's clinics.areas id; the query must
    also join clinics.areas as `scope_ar` on it when the scope is a province.
    """
    if p.national:
        return "TRUE", {}
    if p.scope_area_id:
        return f"{area_column} = :scope_area", {"scope_area": p.scope_area_id}
    return "scope_ar.province_id = :scope_province", {"scope_province": p.scope_province_id}


def area_in_scope(conn, p: Principal, area_id):
    if p.national:
        return True
    if p.scope_area_id:
        return area_id == p.scope_area_id
    province = conn.execute(text("SELECT province_id FROM clinics.areas WHERE id = :a"), {"a": area_id}).scalar()
    return province is not None and str(province) == p.scope_province_id
