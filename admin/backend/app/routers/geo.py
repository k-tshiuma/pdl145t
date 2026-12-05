from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy import text

from ..db import engine
from ..deps import ANY_ADMIN, Principal
from .common import ok

router = APIRouter(prefix="/api/admin", tags=["geo"])


@router.get("/me")
def me(p: Principal = Depends(ANY_ADMIN)):
    return ok({"id": p.id, "username": p.username, "role": p.role,
               "scopeProvinceId": p.scope_province_id, "scopeAreaId": p.scope_area_id, "national": p.national})


@router.get("/geo/provinces")
def provinces(_: Principal = Depends(ANY_ADMIN)):
    with engine.connect() as conn:
        rows = conn.execute(text("SELECT id, name, code FROM clinics.provinces ORDER BY name")).mappings().all()
    return ok([dict(r) for r in rows])


@router.get("/geo/areas")
def areas(province_id: Optional[str] = None, _: Principal = Depends(ANY_ADMIN)):
    """Territories and cities, optionally for one province."""
    sql = "SELECT id, name, kind, province_id FROM clinics.areas"
    params = {}
    if province_id:
        sql += " WHERE province_id = :p"
        params["p"] = province_id
    with engine.connect() as conn:
        rows = conn.execute(text(sql + " ORDER BY name"), params).mappings().all()
    return ok([dict(r) for r in rows])
