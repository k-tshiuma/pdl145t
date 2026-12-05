from datetime import date
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import EmailStr, Field, model_validator
from sqlalchemy import text

from .. import audit, passwords, security
from ..db import engine
from ..dbutil import transaction
from ..deps import ANY_ADMIN, EDITOR, SUPER, Principal, area_in_scope, area_scope_sql
from ..errors import forbidden, invalid, not_found
from .common import Body, like, ok, page_params, paged

router = APIRouter(prefix="/api/admin/staff", tags=["staff"])

Category = Literal["DOCTOR", "NURSE", "MAID", "CIVIL_REGISTRAR"]

# Current assignment and its geography; `scope_ar` is the staff member's area (their clinic's
# area, or a civil registrar's own territory or city).
_FROM = """
    FROM personnel.staff s
    LEFT JOIN personnel.staff_assignments a ON a.staff_id = s.id AND a.ends_on IS NULL
    LEFT JOIN clinics.clinics c ON c.id = a.clinic_id
    LEFT JOIN clinics.areas scope_ar ON scope_ar.id = coalesce(a.area_id, c.area_id)
"""
_SELECT = f"""
    SELECT s.id, s.username, s.first_name, s.last_name, s.post_name, s.national_id, s.service_number,
           s.category, s.status, s.email, s.phone, s.current_address, s.origin_address,
           s.employment_start_date, s.must_change_password, s.last_login,
           (s.locked_until IS NOT NULL AND s.locked_until > now()) AS locked,
           a.clinic_id, c.name AS clinic_name, scope_ar.id AS area_id, scope_ar.name AS area_name,
           scope_ar.province_id, s.created_at, s.updated_at
    {_FROM}
"""
_PROFILE = ("first_name", "last_name", "post_name", "national_id", "service_number", "email", "phone",
            "current_address", "origin_address", "employment_start_date")


class Assignment(Body):
    clinic_id: Optional[UUID] = None
    area_id: Optional[str] = Field(None, max_length=64)

    @model_validator(mode="after")
    def one_target(self):
        if (self.clinic_id is None) == (self.area_id is None):
            raise ValueError("indiquez soit un centre (clinic_id), soit un territoire ou une ville (area_id)")
        return self


class StaffIn(Assignment):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    post_name: Optional[str] = Field(None, max_length=100)
    national_id: str = Field(min_length=3, max_length=40)
    service_number: str = Field(min_length=1, max_length=40)
    category: Category
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9._-]+$")
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=30)
    current_address: Optional[str] = Field(None, max_length=300)
    origin_address: Optional[str] = Field(None, max_length=300)
    employment_start_date: Optional[date] = None


class StaffPatch(Body):
    first_name: Optional[str] = Field(None, min_length=1, max_length=100)
    last_name: Optional[str] = Field(None, min_length=1, max_length=100)
    post_name: Optional[str] = Field(None, max_length=100)
    national_id: Optional[str] = Field(None, min_length=3, max_length=40)
    service_number: Optional[str] = Field(None, min_length=1, max_length=40)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=30)
    current_address: Optional[str] = Field(None, max_length=300)
    origin_address: Optional[str] = Field(None, max_length=300)
    employment_start_date: Optional[date] = None


def _load(conn, p, staff_id):
    cond, params = area_scope_sql(p, "scope_ar.id")
    row = conn.execute(text(f"{_SELECT} WHERE s.id = :id AND {cond}"), {"id": str(staff_id), **params}).mappings().first()
    if row is None:
        raise not_found("Membre du personnel")
    result = dict(row)
    result["assignments"] = [dict(r) for r in conn.execute(text("""
        SELECT a.id, a.clinic_id, c.name AS clinic_name, a.area_id, ar.name AS area_name, a.starts_on, a.ends_on
        FROM personnel.staff_assignments a
        LEFT JOIN clinics.clinics c ON c.id = a.clinic_id
        LEFT JOIN clinics.areas ar ON ar.id = a.area_id
        WHERE a.staff_id = :id ORDER BY a.starts_on DESC, a.created_at DESC
    """), {"id": str(staff_id)}).mappings()]
    return result


def _check_target(conn, p, category, target: Assignment):
    """The clinic or area must exist, be in the admin's scope, and suit the category."""
    if category == "CIVIL_REGISTRAR" and target.area_id is None:
        raise invalid("Un officier d'état civil est affecté à un territoire ou une ville")
    if category != "CIVIL_REGISTRAR" and target.clinic_id is None:
        raise invalid("Ce membre du personnel doit être affecté à un centre de santé")
    if target.clinic_id:
        row = conn.execute(text("SELECT area_id, status FROM clinics.clinics WHERE id = :c"),
                           {"c": str(target.clinic_id)}).first()
        if row is None:
            raise not_found("Centre de santé")
        if row.status != "ACTIVE":
            raise invalid("Ce centre de santé est désactivé")
        area_id = row.area_id
    else:
        if not conn.execute(text("SELECT 1 FROM clinics.areas WHERE id = :a"), {"a": target.area_id}).first():
            raise not_found("Territoire ou ville")
        area_id = target.area_id
    if not area_in_scope(conn, p, area_id):
        raise forbidden("Cette affectation est hors de votre zone de compétence")


def _revoke_sessions(conn, staff_id):
    conn.execute(text("UPDATE admin.refresh_tokens SET revoked_at = now() "
                      "WHERE account_type = 'STAFF' AND account_id = :id AND revoked_at IS NULL"), {"id": str(staff_id)})


@router.get("")
def list_staff(q: Optional[str] = None, category: Optional[Category] = None,
               status: Optional[Literal["ACTIVE", "INACTIVE"]] = None, clinic_id: Optional[UUID] = None,
               page=Depends(page_params), p: Principal = Depends(ANY_ADMIN)):
    cond, params = area_scope_sql(p, "scope_ar.id")
    where = [cond]
    if like(q):
        where.append("(lower(s.username) LIKE :q OR lower(s.first_name || ' ' || s.last_name) LIKE :q "
                     "OR lower(coalesce(s.national_id, '')) LIKE :q OR lower(coalesce(s.service_number, '')) LIKE :q)")
        params["q"] = like(q)
    for name, value in (("category", category), ("status", status)):
        if value:
            where.append(f"s.{name} = :{name}")
            params[name] = value
    if clinic_id:
        where.append("a.clinic_id = :clinic")
        params["clinic"] = str(clinic_id)
    w = " AND ".join(where)
    with engine.connect() as conn:
        return ok(paged(conn, f"{_SELECT} WHERE {w} ORDER BY s.last_name, s.first_name",
                        f"SELECT count(*) {_FROM} WHERE {w}", params, page))


@router.get("/{staff_id}")
def get_staff(staff_id: UUID, p: Principal = Depends(ANY_ADMIN)):
    with engine.connect() as conn:
        return ok(_load(conn, p, staff_id))


@router.post("", status_code=201)
def create_staff(body: StaffIn, p: Principal = Depends(EDITOR)):
    """Creates the account with a one-time password, returned once; it must be changed at first login."""
    values = body.values()
    one_time = passwords.one_time_password()
    with transaction() as conn:
        _check_target(conn, p, body.category, body)
        staff_id = conn.execute(text(f"""
            INSERT INTO personnel.staff ({', '.join(_PROFILE)}, category, username, password_hash,
                                         must_change_password, created_by)
            VALUES ({', '.join(':' + f for f in _PROFILE)}, :category, :username, :password_hash, true, :created_by)
            RETURNING id
        """), {**{f: values[f] for f in _PROFILE}, "category": body.category, "username": body.username,
               "password_hash": security.password_hasher.hash(one_time), "created_by": p.id}).scalar_one()
        conn.execute(text("INSERT INTO personnel.staff_assignments (staff_id, clinic_id, area_id, created_by) "
                          "VALUES (:s, :c, :a, :by)"),
                     {"s": staff_id, "c": str(body.clinic_id) if body.clinic_id else None, "a": body.area_id, "by": p.id})
        audit.record(conn, "STAFF_CREATED", account=p, entity_type="staff", entity_id=str(staff_id),
                     details=values, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id), oneTimePassword=one_time)


@router.patch("/{staff_id}")
def update_staff(staff_id: UUID, body: StaffPatch, p: Principal = Depends(EDITOR)):
    changes = body.values(exclude_unset=True)
    with transaction() as conn:
        before = _load(conn, p, staff_id)
        if changes:
            sets = ", ".join(f"{k} = :{k}" for k in changes)
            conn.execute(text(f"UPDATE personnel.staff SET {sets}, updated_at = now() WHERE id = :id"),
                         {**changes, "id": str(staff_id)})
            audit.record(conn, "STAFF_UPDATED", account=p, entity_type="staff", entity_id=str(staff_id),
                         old={k: before.get(k) for k in changes}, details=changes, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id))


@router.post("/{staff_id}/assignment")
def reassign_staff(staff_id: UUID, body: Assignment, p: Principal = Depends(EDITOR)):
    """Ends the current assignment today and starts the new one; the history is kept."""
    with transaction() as conn:
        before = _load(conn, p, staff_id)
        _check_target(conn, p, before["category"], body)
        if (body.clinic_id and str(body.clinic_id) == str(before["clinic_id"])) or \
           (body.area_id and before["clinic_id"] is None and body.area_id == before["area_id"]):
            raise invalid("Ce membre du personnel est déjà affecté ici")
        conn.execute(text("UPDATE personnel.staff_assignments SET ends_on = current_date "
                          "WHERE staff_id = :s AND ends_on IS NULL"), {"s": str(staff_id)})
        conn.execute(text("INSERT INTO personnel.staff_assignments (staff_id, clinic_id, area_id, created_by) "
                          "VALUES (:s, :c, :a, :by)"),
                     {"s": str(staff_id), "c": str(body.clinic_id) if body.clinic_id else None, "a": body.area_id, "by": p.id})
        # The clinic is in the access token: end sessions so the next login carries the new one.
        _revoke_sessions(conn, staff_id)
        audit.record(conn, "STAFF_REASSIGNED", account=p, entity_type="staff", entity_id=str(staff_id),
                     old={"clinic_id": before["clinic_id"], "area_id": before["area_id"]},
                     details=body.values(), ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id))


def _set_status(staff_id, p, status, action):
    with transaction() as conn:
        _load(conn, p, staff_id)
        conn.execute(text("UPDATE personnel.staff SET status = :st, updated_at = now() WHERE id = :id"),
                     {"st": status, "id": str(staff_id)})
        if status == "INACTIVE":
            _revoke_sessions(conn, staff_id)
        audit.record(conn, action, account=p, entity_type="staff", entity_id=str(staff_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id))


@router.post("/{staff_id}/deactivate")
def deactivate_staff(staff_id: UUID, p: Principal = Depends(EDITOR)):
    return _set_status(staff_id, p, "INACTIVE", "STAFF_DEACTIVATED")


@router.post("/{staff_id}/activate")
def activate_staff(staff_id: UUID, p: Principal = Depends(EDITOR)):
    return _set_status(staff_id, p, "ACTIVE", "STAFF_ACTIVATED")


@router.post("/{staff_id}/reset-password")
def reset_staff_password(staff_id: UUID, p: Principal = Depends(EDITOR)):
    """New one-time password (returned once), unlocks the account and ends its sessions."""
    one_time = passwords.one_time_password()
    with transaction() as conn:
        _load(conn, p, staff_id)
        conn.execute(text("""
            UPDATE personnel.staff SET password_hash = :h, must_change_password = true,
                   failed_login_attempts = 0, locked_until = NULL, updated_at = now()
            WHERE id = :id
        """), {"h": security.password_hasher.hash(one_time), "id": str(staff_id)})
        _revoke_sessions(conn, staff_id)
        audit.record(conn, "STAFF_PASSWORD_RESET", account=p, entity_type="staff", entity_id=str(staff_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id), oneTimePassword=one_time)


@router.post("/{staff_id}/unlock")
def unlock_staff(staff_id: UUID, p: Principal = Depends(EDITOR)):
    with transaction() as conn:
        _load(conn, p, staff_id)
        conn.execute(text("UPDATE personnel.staff SET failed_login_attempts = 0, locked_until = NULL WHERE id = :id"),
                     {"id": str(staff_id)})
        audit.record(conn, "STAFF_UNLOCKED", account=p, entity_type="staff", entity_id=str(staff_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, staff_id))


@router.delete("/{staff_id}")
def delete_staff(staff_id: UUID, p: Principal = Depends(SUPER)):
    """Only for an account that never did anything: anyone who registered a birth must be deactivated instead."""
    with transaction() as conn:
        before = _load(conn, p, staff_id)
        conn.execute(text("DELETE FROM admin.refresh_tokens WHERE account_type = 'STAFF' AND account_id = :id"),
                     {"id": str(staff_id)})
        conn.execute(text("DELETE FROM personnel.staff_assignments WHERE staff_id = :id"), {"id": str(staff_id)})
        conn.execute(text("DELETE FROM personnel.staff WHERE id = :id"), {"id": str(staff_id)})
        audit.record(conn, "STAFF_DELETED", account=p, entity_type="staff", entity_id=str(staff_id),
                     old={k: v for k, v in before.items() if k != "assignments"}, ip=p.ip, user_agent=p.user_agent)
    return ok(None, message="Compte supprimé")
