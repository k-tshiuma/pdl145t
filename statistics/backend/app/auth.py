"""The signed-in user, from a token issued by the Administration service."""
from dataclasses import dataclass
from typing import Optional

import jwt
from fastapi import Request

from . import config


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


@dataclass
class Viewer:
    id: str
    username: str
    role: str
    account_type: str  # 'ADMIN' or 'STAFF' (audit actor type)
    province_id: Optional[str]  # set for an admin limited to a province (or to an area in it)
    area_id: Optional[str]      # set for an admin limited to one territory or city
    ip: Optional[str]
    user_agent: Optional[str]

    @property
    def national(self):
        return not (self.province_id or self.area_id)


def current_viewer(request: Request) -> Viewer:
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise ApiError(401, "AUTHENTICATION_ERROR", "Token d'authentification manquant")
    try:
        claims = jwt.decode(header[7:], config.JWT_PUBLIC_KEY, algorithms=["RS256"],
                            audience=config.JWT_AUDIENCE, issuer=config.JWT_ISSUER)
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "AUTHENTICATION_ERROR", "Session expirée — veuillez vous reconnecter")
    except jwt.InvalidTokenError:
        raise ApiError(401, "AUTHENTICATION_ERROR", "Token invalide")
    typ, role = claims.get("typ"), claims.get("role")
    if not ((typ == "admin" and role in config.ADMIN_ROLES) or (typ == "staff" and role in config.STAFF_ROLES)):
        raise ApiError(403, "AUTHORIZATION_ERROR",
                       "Les statistiques sont réservées aux administrateurs, auditeurs et médecins")
    if typ == "staff" and not claims.get("province_id"):
        raise ApiError(403, "AUTHORIZATION_ERROR", "Aucune affectation active — contactez votre administrateur")
    # The zone comes from the token (valid 15 minutes): an ADMIN's own scope, or a doctor's
    # clinic province. Super admins and auditors see the whole country.
    province, area = None, None
    if role == "ADMIN":
        province, area = claims.get("province_id"), claims.get("area_id")
    elif typ == "staff":
        province = claims.get("province_id")
    return Viewer(
        id=claims["sub"], username=claims.get("username", ""), role=role, account_type=typ.upper(),
        province_id=province, area_id=area,
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
