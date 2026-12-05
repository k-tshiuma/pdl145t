from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from sqlalchemy import text

from ..db import engine
from ..deps import ANY_ADMIN, SUPER_OR_AUDITOR, Principal
from .common import ok, page_params, paged

router = APIRouter(prefix="/api/admin/audit", tags=["audit"])

_SELECT = """
    SELECT id, seq, occurred_at, service, actor_type, actor_id, actor_username, action, entity_type,
           entity_id, clinic_id, result, error_message, ip_address, request_id, old_values, new_values
    FROM audit.events
"""


@router.get("")
def list_events(service: Optional[Literal["admin", "births", "statistics", "legacy"]] = None,
                action: Optional[str] = None, actor: Optional[str] = None,
                entity_type: Optional[str] = None, entity_id: Optional[str] = None,
                result: Optional[Literal["SUCCESS", "FAILURE", "PARTIAL"]] = None,
                date_from: Optional[datetime] = None, date_to: Optional[datetime] = None,
                page=Depends(page_params), p: Principal = Depends(ANY_ADMIN)):
    """Newest first. Super admins and auditors see everything; other admins see their own actions."""
    where, params = [], {}
    if p.role == "ADMIN":
        where.append("actor_id = :me")
        params["me"] = p.id
    if action:
        where.append("action ILIKE :action")
        params["action"] = f"%{action}%"
    if actor:
        where.append("actor_username ILIKE :actor")
        params["actor"] = f"%{actor}%"
    for name, value in (("service", service), ("entity_type", entity_type), ("entity_id", entity_id), ("result", result)):
        if value:
            where.append(f"{name} = :{name}")
            params[name] = value
    if date_from:
        where.append("occurred_at >= :date_from")
        params["date_from"] = date_from
    if date_to:
        where.append("occurred_at <= :date_to")
        params["date_to"] = date_to
    w = " AND ".join(where) or "TRUE"
    with engine.connect() as conn:
        return ok(paged(conn, f"{_SELECT} WHERE {w} ORDER BY seq DESC",
                        f"SELECT count(*) FROM audit.events WHERE {w}", params, page))


@router.get("/verify")
def verify_chain(_: Principal = Depends(SUPER_OR_AUDITOR)):
    """Checks the hash chain: any edited or deleted event breaks it."""
    with engine.connect() as conn:
        broken = conn.execute(text("SELECT audit.verify_chain()")).scalar()
        count = conn.execute(text("SELECT count(*) FROM audit.events")).scalar_one()
    return ok({"intact": broken is None, "firstBrokenSeq": broken, "events": count,
               "checkedAt": datetime.now().astimezone().isoformat()})
