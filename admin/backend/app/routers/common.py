from typing import Optional

from fastapi import Query
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy import text


class Page(BaseModel):
    page: int = 1
    limit: int = 25

    @property
    def offset(self):
        return (self.page - 1) * self.limit


def page_params(page: int = Query(1, ge=1), limit: int = Query(25, ge=1, le=200)) -> Page:
    return Page(page=page, limit=limit)


def paged(conn, select_sql, count_sql, params, page: Page):
    """Runs a list query and its count; returns the paginated shape the frontends use."""
    total = conn.execute(text(count_sql), params).scalar_one()
    rows = conn.execute(text(f"{select_sql} LIMIT :_limit OFFSET :_offset"),
                        {**params, "_limit": page.limit, "_offset": page.offset}).mappings().all()
    return {"data": [dict(r) for r in rows], "total": total, "page": page.page, "limit": page.limit,
            "totalPages": max(1, -(-total // page.limit))}


def ok(data=None, **extra):
    return {"success": True, "data": data, **extra}


class Body(BaseModel):
    """Request bodies: unknown fields are rejected, blank strings become null."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @model_validator(mode="before")
    @classmethod
    def blank_to_none(cls, data):
        # Forms send "" for empty fields; treat that as "no value" before length checks run.
        if isinstance(data, dict):
            return {k: (None if isinstance(v, str) and not v.strip() else v) for k, v in data.items()}
        return data

    def values(self, exclude_unset=False):
        return self.model_dump(exclude_unset=exclude_unset)


def like(q: Optional[str]):
    return f"%{q.strip().lower()}%" if q and q.strip() else None
