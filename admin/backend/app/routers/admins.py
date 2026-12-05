from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import EmailStr, Field, model_validator
from sqlalchemy import text

from .. import audit, passwords, security
from ..db import engine
from ..dbutil import transaction
from ..deps import SUPER, SUPER_OR_AUDITOR, Principal
from ..errors import invalid, not_found
from .common import Body, like, ok, page_params, paged

router = APIRouter(prefix="/api/admin/admins", tags=["admins"])

Role = Literal["SUPER_ADMIN", "ADMIN", "AUDITOR"]

_SELECT = """
    SELECT a.id, a.username, a.first_name, a.last_name, a.post_name, a.national_id, a.service_number,
           a.role, a.status, a.email, a.phone, a.address, a.scope_province_id, sp.name AS scope_province_name,
           a.scope_area_id, sa.name AS scope_area_name, a.must_change_password, a.last_login,
           (a.locked_until IS NOT NULL AND a.locked_until > now()) AS locked, a.created_at, a.updated_at
    FROM admin.admins a
    LEFT JOIN clinics.provinces sp ON sp.id = a.scope_province_id
    LEFT JOIN clinics.areas sa ON sa.id = a.scope_area_id
"""
_PROFILE = ("first_name", "last_name", "post_name", "national_id", "service_number", "email", "phone", "address")


class Scope(Body):
    role: Role
    scope_province_id: Optional[UUID] = None
    scope_area_id: Optional[str] = Field(None, max_length=64)

    @model_validator(mode="after")
    def valid_scope(self):
        if self.role != "ADMIN" and (self.scope_province_id or self.scope_area_id):
            raise ValueError("seul un ADMIN peut avoir une zone de compétence")
        if self.scope_province_id and self.scope_area_id:
            raise ValueError("choisissez une province OU un territoire/ville, pas les deux")
        return self


class AdminIn(Scope):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    post_name: Optional[str] = Field(None, max_length=100)
    national_id: str = Field(min_length=3, max_length=40)
    service_number: str = Field(min_length=1, max_length=40)
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9._-]+$")
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=30)
    address: Optional[str] = Field(None, max_length=300)


class AdminPatch(Body):
    first_name: Optional[str] = Field(None, min_length=1, max_length=100)
    last_name: Optional[str] = Field(None, min_length=1, max_length=100)
    post_name: Optional[str] = Field(None, max_length=100)
    national_id: Optional[str] = Field(None, min_length=3, max_length=40)
    service_number: Optional[str] = Field(None, min_length=1, max_length=40)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=30)
    address: Optional[str] = Field(None, max_length=300)


def _load(conn, admin_id):
    row = conn.execute(text(f"{_SELECT} WHERE a.id = :id"), {"id": str(admin_id)}).mappings().first()
    if row is None:
        raise not_found("Administrateur")
    return dict(row)


def _not_self(p, admin_id, what):
    if str(admin_id) == p.id:
        raise invalid(f"Vous ne pouvez pas {what} votre propre compte")


def _end_sessions(conn, admin_id):
    """Revokes refresh tokens and bumps perm_version so current access tokens stop working too."""
    conn.execute(text("UPDATE admin.refresh_tokens SET revoked_at = now() "
                      "WHERE account_type = 'ADMIN' AND account_id = :id AND revoked_at IS NULL"), {"id": str(admin_id)})
    conn.execute(text("UPDATE admin.admins SET perm_version = perm_version + 1 WHERE id = :id"), {"id": str(admin_id)})


@router.get("")
def list_admins(q: Optional[str] = None, role: Optional[Role] = None,
                status: Optional[Literal["ACTIVE", "INACTIVE"]] = None,
                page=Depends(page_params), _: Principal = Depends(SUPER_OR_AUDITOR)):
    where, params = ["TRUE"], {}
    if like(q):
        where.append("(lower(a.username) LIKE :q OR lower(a.first_name || ' ' || a.last_name) LIKE :q)")
        params["q"] = like(q)
    for name, value in (("role", role), ("status", status)):
        if value:
            where.append(f"a.{name} = :{name}")
            params[name] = value
    w = " AND ".join(where)
    with engine.connect() as conn:
        return ok(paged(conn, f"{_SELECT} WHERE {w} ORDER BY a.last_name, a.first_name",
                        f"SELECT count(*) FROM admin.admins a WHERE {w}", params, page))


@router.get("/{admin_id}")
def get_admin(admin_id: UUID, _: Principal = Depends(SUPER_OR_AUDITOR)):
    with engine.connect() as conn:
        return ok(_load(conn, admin_id))


@router.post("", status_code=201)
def create_admin(body: AdminIn, p: Principal = Depends(SUPER)):
    values = body.values()
    one_time = passwords.one_time_password()
    with transaction() as conn:
        admin_id = conn.execute(text(f"""
            INSERT INTO admin.admins ({', '.join(_PROFILE)}, username, password_hash, role,
                                      scope_province_id, scope_area_id, must_change_password, created_by)
            VALUES ({', '.join(':' + f for f in _PROFILE)}, :username, :password_hash, :role,
                    :scope_province_id, :scope_area_id, true, :created_by)
            RETURNING id
        """), {**{f: values[f] for f in _PROFILE}, "username": body.username, "role": body.role,
               "scope_province_id": str(body.scope_province_id) if body.scope_province_id else None,
               "scope_area_id": body.scope_area_id,
               "password_hash": security.password_hasher.hash(one_time), "created_by": p.id}).scalar_one()
        audit.record(conn, "ADMIN_CREATED", account=p, entity_type="admin", entity_id=str(admin_id),
                     details=values, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, admin_id), oneTimePassword=one_time)


@router.patch("/{admin_id}")
def update_admin(admin_id: UUID, body: AdminPatch, p: Principal = Depends(SUPER)):
    changes = body.values(exclude_unset=True)
    with transaction() as conn:
        before = _load(conn, admin_id)
        if changes:
            sets = ", ".join(f"{k} = :{k}" for k in changes)
            conn.execute(text(f"UPDATE admin.admins SET {sets}, updated_at = now() WHERE id = :id"),
                         {**changes, "id": str(admin_id)})
            audit.record(conn, "ADMIN_UPDATED", account=p, entity_type="admin", entity_id=str(admin_id),
                         old={k: before.get(k) for k in changes}, details=changes, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, admin_id))


@router.put("/{admin_id}/role")
def change_role(admin_id: UUID, body: Scope, p: Principal = Depends(SUPER)):
    """Changes role and scope; the admin's sessions end so the new rights apply at once."""
    _not_self(p, admin_id, "modifier le rôle de")
    with transaction() as conn:
        before = _load(conn, admin_id)
        conn.execute(text("UPDATE admin.admins SET role = :role, scope_province_id = :sp, scope_area_id = :sa, "
                          "updated_at = now() WHERE id = :id"),
                     {"role": body.role, "sp": str(body.scope_province_id) if body.scope_province_id else None,
                      "sa": body.scope_area_id, "id": str(admin_id)})
        _end_sessions(conn, admin_id)
        audit.record(conn, "ADMIN_ROLE_CHANGED", account=p, entity_type="admin", entity_id=str(admin_id),
                     old={k: before[k] for k in ("role", "scope_province_id", "scope_area_id")},
                     details=body.values(), ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, admin_id))


def _set_status(admin_id, p, status, action):
    with transaction() as conn:
        _load(conn, admin_id)
        conn.execute(text("UPDATE admin.admins SET status = :s, updated_at = now() WHERE id = :id"),
                     {"s": status, "id": str(admin_id)})
        if status == "INACTIVE":
            _end_sessions(conn, admin_id)
        audit.record(conn, action, account=p, entity_type="admin", entity_id=str(admin_id),
                     ip=p.ip, user_agent=p.user_agent)
    with engine.connect() as conn:
        return ok(_load(conn, admin_id))


@router.post("/{admin_id}/deactivate")
def deactivate_admin(admin_id: UUID, p: Principal = Depends(SUPER)):
    _not_self(p, admin_id, "désactiver")
    return _set_status(admin_id, p, "INACTIVE", "ADMIN_DEACTIVATED")


@router.post("/{admin_id}/activate")
def activate_admin(admin_id: UUID, p: Principal = Depends(SUPER)):
    return _set_status(admin_id, p, "ACTIVE", "ADMIN_ACTIVATED")


@router.post("/{admin_id}/reset-password")
def reset_admin_password(admin_id: UUID, p: Principal = Depends(SUPER)):
    _not_self(p, admin_id, "réinitialiser le mot de passe de")
    one_time = passwords.one_time_password()
    with transaction() as conn:
        _load(conn, admin_id)
        conn.execute(text("""
            UPDATE admin.admins SET password_hash = :h, must_change_password = true,
                   failed_login_attempts = 0, locked_until = NULL, updated_at = now()
            WHERE id = :id
        """), {"h": security.password_hasher.hash(one_time), "id": str(admin_id)})
        _end_sessions(conn, admin_id)
        audit.record(conn, "ADMIN_PASSWORD_RESET", account=p, entity_type="admin", entity_id=str(admin_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, admin_id), oneTimePassword=one_time)


@router.post("/{admin_id}/unlock")
def unlock_admin(admin_id: UUID, p: Principal = Depends(SUPER)):
    with transaction() as conn:
        _load(conn, admin_id)
        conn.execute(text("UPDATE admin.admins SET failed_login_attempts = 0, locked_until = NULL WHERE id = :id"),
                     {"id": str(admin_id)})
        audit.record(conn, "ADMIN_UNLOCKED", account=p, entity_type="admin", entity_id=str(admin_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, admin_id))


@router.delete("/{admin_id}")
def delete_admin(admin_id: UUID, p: Principal = Depends(SUPER)):
    _not_self(p, admin_id, "supprimer")
    with transaction() as conn:
        before = _load(conn, admin_id)
        conn.execute(text("DELETE FROM admin.refresh_tokens WHERE account_type = 'ADMIN' AND account_id = :id"),
                     {"id": str(admin_id)})
        conn.execute(text("DELETE FROM admin.admins WHERE id = :id"), {"id": str(admin_id)})
        audit.record(conn, "ADMIN_DELETED", account=p, entity_type="admin", entity_id=str(admin_id),
                     old=before, ip=p.ip, user_agent=p.user_agent)
    return ok(None, message="Compte supprimé")
