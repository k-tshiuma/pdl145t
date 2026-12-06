from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import EmailStr, Field
from sqlalchemy import text

from .. import audit
from ..db import engine
from ..dbutil import transaction
from ..deps import ANY_ADMIN, EDITOR, SUPER, Principal, area_in_scope, area_scope_sql
from ..errors import forbidden, not_found
from .common import Body, like, ok, page_params, paged

router = APIRouter(prefix="/api/admin/clinics", tags=["clinics"])

_SELECT = """
    SELECT c.id, c.name, c.code, c.status, c.address, c.email, c.phone, c.director_name,
           c.latitude, c.longitude, c.timezone, c.area_id, scope_ar.name AS area_name, scope_ar.kind AS area_kind,
           scope_ar.province_id, p.name AS province_name, c.created_at, c.updated_at,
           (SELECT count(*) FROM personnel.staff_assignments a
            WHERE a.clinic_id = c.id AND a.ends_on IS NULL) AS staff_count
    FROM clinics.clinics c
    JOIN clinics.areas scope_ar ON scope_ar.id = c.area_id
    JOIN clinics.provinces p ON p.id = scope_ar.province_id
"""
_FIELDS = ("name", "code", "area_id", "address", "email", "phone", "director_name", "latitude", "longitude", "timezone")
# The DRC's two time zones. Left empty, a clinic takes its province's (database trigger).
TimeZone = Literal["Africa/Kinshasa", "Africa/Lubumbashi"]


class ClinicIn(Body):
    name: str = Field(min_length=2, max_length=200)
    code: Optional[str] = Field(None, max_length=30)
    area_id: str = Field(min_length=1, max_length=64)
    address: Optional[str] = Field(None, max_length=300)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(None, max_length=30)
    director_name: Optional[str] = Field(None, max_length=150)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    timezone: Optional[TimeZone] = None


class ClinicPatch(ClinicIn):
    name: Optional[str] = Field(None, min_length=2, max_length=200)
    area_id: Optional[str] = Field(None, min_length=1, max_length=64)


def _load(conn, p, clinic_id):
    cond, params = area_scope_sql(p, "c.area_id")
    row = conn.execute(text(f"{_SELECT} WHERE c.id = :id AND {cond}"), {"id": str(clinic_id), **params}).mappings().first()
    if row is None:
        raise not_found("Centre de santé")
    return dict(row)


def _check_area(conn, p, area_id):
    if not conn.execute(text("SELECT 1 FROM clinics.areas WHERE id = :a"), {"a": area_id}).first():
        raise not_found("Territoire ou ville")
    if not area_in_scope(conn, p, area_id):
        raise forbidden("Ce territoire est hors de votre zone de compétence")


@router.get("")
def list_clinics(q: Optional[str] = None, status: Optional[Literal["ACTIVE", "INACTIVE"]] = None,
                 province_id: Optional[UUID] = None, area_id: Optional[str] = None,
                 page=Depends(page_params), p: Principal = Depends(ANY_ADMIN)):
    cond, params = area_scope_sql(p, "c.area_id")
    where = [cond]
    if like(q):
        where.append("(lower(c.name) LIKE :q OR lower(coalesce(c.code, '')) LIKE :q)")
        params["q"] = like(q)
    if status:
        where.append("c.status = :status")
        params["status"] = status
    if province_id:
        where.append("scope_ar.province_id = :province")
        params["province"] = str(province_id)
    if area_id:
        where.append("c.area_id = :area")
        params["area"] = area_id
    w = " AND ".join(where)
    with engine.connect() as conn:
        return ok(paged(conn, f"{_SELECT} WHERE {w} ORDER BY c.name",
                        f"SELECT count(*) FROM clinics.clinics c JOIN clinics.areas scope_ar ON scope_ar.id = c.area_id WHERE {w}",
                        params, page))


@router.get("/{clinic_id}")
def get_clinic(clinic_id: UUID, p: Principal = Depends(ANY_ADMIN)):
    with engine.connect() as conn:
        return ok(_load(conn, p, clinic_id))


@router.post("", status_code=201)
def create_clinic(body: ClinicIn, p: Principal = Depends(EDITOR)):
    values = body.values()
    with transaction() as conn:
        _check_area(conn, p, values["area_id"])
        clinic_id = conn.execute(text(f"""
            INSERT INTO clinics.clinics ({', '.join(_FIELDS)}, created_by)
            VALUES ({', '.join(':' + f for f in _FIELDS)}, :created_by) RETURNING id
        """), {**values, "created_by": p.id}).scalar_one()
        audit.record(conn, "CLINIC_CREATED", account=p, entity_type="clinic", entity_id=str(clinic_id),
                     details=values, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, clinic_id))


@router.patch("/{clinic_id}")
def update_clinic(clinic_id: UUID, body: ClinicPatch, p: Principal = Depends(EDITOR)):
    changes = body.values(exclude_unset=True)
    with transaction() as conn:
        before = _load(conn, p, clinic_id)
        if "area_id" in changes:
            _check_area(conn, p, changes["area_id"])
            # Moved without a chosen zone: take the new province's (NULL is filled by the trigger).
            changes.setdefault("timezone", None)
        if changes:
            sets = ", ".join(f"{k} = :{k}" for k in changes)
            conn.execute(text(f"UPDATE clinics.clinics SET {sets}, updated_at = now() WHERE id = :id"),
                         {**changes, "id": str(clinic_id)})
            audit.record(conn, "CLINIC_UPDATED", account=p, entity_type="clinic", entity_id=str(clinic_id),
                         old={k: before.get(k) for k in changes}, details=changes, ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, clinic_id))


def _set_status(clinic_id, p, status, action):
    with transaction() as conn:
        _load(conn, p, clinic_id)
        conn.execute(text("UPDATE clinics.clinics SET status = :s, updated_at = now() WHERE id = :id"),
                     {"s": status, "id": str(clinic_id)})
        audit.record(conn, action, account=p, entity_type="clinic", entity_id=str(clinic_id),
                     ip=p.ip, user_agent=p.user_agent)
        return ok(_load(conn, p, clinic_id))


@router.post("/{clinic_id}/deactivate")
def deactivate_clinic(clinic_id: UUID, p: Principal = Depends(EDITOR)):
    """Staff of an inactive clinic can no longer sign in (checked by the login service)."""
    return _set_status(clinic_id, p, "INACTIVE", "CLINIC_DEACTIVATED")


@router.post("/{clinic_id}/activate")
def activate_clinic(clinic_id: UUID, p: Principal = Depends(EDITOR)):
    return _set_status(clinic_id, p, "ACTIVE", "CLINIC_ACTIVATED")


@router.delete("/{clinic_id}")
def delete_clinic(clinic_id: UUID, p: Principal = Depends(SUPER)):
    """Only possible for a clinic nothing refers to (no staff history, no births)."""
    with transaction() as conn:
        before = _load(conn, p, clinic_id)
        conn.execute(text("DELETE FROM clinics.clinics WHERE id = :id"), {"id": str(clinic_id)})
        audit.record(conn, "CLINIC_DELETED", account=p, entity_type="clinic", entity_id=str(clinic_id),
                     old=before, ip=p.ip, user_agent=p.user_agent)
    return ok(None, message="Centre supprimé")
