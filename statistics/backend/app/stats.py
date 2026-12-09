"""Statistics computed from the de-identified views.

Population (same definition as the previous Node service, see
statistics/implementation_plan.md): registered men + registered women (parents, by
gender) + registered children. Children are counted from VALIDATED births only, so
abandoned drafts are not counted. Geography: a parent is placed by their address
(territory, city or province); a child by the area of the clinic where the birth
was registered.
"""
import csv
import io
import json
from dataclasses import dataclass
from datetime import date
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import text

from .auth import ApiError, Viewer, current_viewer
from .db import engine

router = APIRouter(prefix="/api/stats", tags=["stats"])

AGE_BUCKETS = [("65+", 65, 999), ("55-64", 55, 64), ("45-54", 45, 54), ("35-44", 35, 44),
               ("25-34", 25, 34), ("15-24", 15, 24), ("05-14", 5, 14), ("00-04", 0, 4)]


@dataclass
class Area:
    province_id: Optional[str]
    area_id: Optional[str]

    def where(self, alias=""):
        """SQL condition (and params) for rows that have province_id and area_id columns."""
        p = f"{alias}." if alias else ""
        conds, params = ["TRUE"], {}
        if self.province_id:
            conds.append(f"{p}province_id = :province")
            params["province"] = self.province_id
        if self.area_id:
            conds.append(f"{p}area_id = :area")
            params["area"] = self.area_id
        return " AND ".join(conds), params


def resolve_area(conn, viewer: Viewer, province_id: Optional[UUID], territory_id: Optional[str]) -> Area:
    """The requested filter, checked against the geography and the viewer's zone."""
    province = str(province_id) if province_id else None
    if territory_id:
        owner = conn.execute(text("SELECT province_id FROM clinics.v_geo WHERE area_id = :a"), {"a": territory_id}).scalar()
        if owner is None:
            raise ApiError(404, "NOT_FOUND", "Territoire ou ville introuvable")
        if province and province != str(owner):
            raise ApiError(400, "VALIDATION_ERROR", "Ce territoire n'appartient pas à la province choisie")
        province = str(owner)
    elif province and not conn.execute(text("SELECT 1 FROM clinics.v_geo WHERE province_id = :p LIMIT 1"), {"p": province}).first():
        raise ApiError(404, "NOT_FOUND", "Province introuvable")

    outside = ApiError(403, "AUTHORIZATION_ERROR", "Cette zone est hors de votre zone de compétence")
    if viewer.area_id:
        if (territory_id and territory_id != viewer.area_id) or (province and province != viewer.province_id):
            raise outside
        return Area(viewer.province_id, viewer.area_id)
    if viewer.province_id:
        if province and province != viewer.province_id:
            raise outside
        return Area(viewer.province_id, territory_id)
    return Area(province, territory_id)


def filters(province_id: Optional[str] = Query(None), territory_id: Optional[str] = Query(None, max_length=64),
            viewer: Viewer = Depends(current_viewer)):
    # The dashboard sends empty values for "all provinces" / "all territories".
    try:
        province = UUID(province_id) if province_id else None
    except ValueError:
        raise ApiError(400, "VALIDATION_ERROR", "Paramètre invalide : province_id")
    with engine.connect() as conn:
        return resolve_area(conn, viewer, province, territory_id or None)


def kpi_counts(conn, area: Area):
    w, params = area.where()
    row = conn.execute(text(f"""
        SELECT (SELECT count(*) FROM family.v_stats_parents WHERE gender = 'M' AND {w}) AS hommes,
               (SELECT count(*) FROM family.v_stats_parents WHERE gender = 'F' AND {w}) AS femmes,
               (SELECT count(*) FROM family.v_stats_births WHERE status = 'VALIDATED' AND {w}) AS enfants
    """), params).mappings().one()
    return {"population_totale": row["hommes"] + row["femmes"] + row["enfants"], **row}


@router.get("/kpi")
def kpi(area: Area = Depends(filters)):
    with engine.connect() as conn:
        return kpi_counts(conn, area)


@router.get("/geo")
def geo(viewer: Viewer = Depends(current_viewer)):
    """Provinces and their territories and cities, limited to the viewer's zone."""
    w, params = Area(viewer.province_id, viewer.area_id).where()
    with engine.connect() as conn:
        rows = conn.execute(text(f"SELECT * FROM clinics.v_geo WHERE {w} ORDER BY province_name, area_name"),
                            params).mappings().all()
    provinces = {r["province_id"]: {"id": str(r["province_id"]), "province_name": r["province_name"],
                                    "code": r["province_code"]} for r in rows}
    territoires = [{"id": r["area_id"], "name": r["area_name"], "kind": r["area_kind"],
                    "province_id": str(r["province_id"])} for r in rows]
    # The viewer's own zone (none for the whole country), so the dashboard can name it.
    return {"provinces": sorted(provinces.values(), key=lambda p: p["province_name"]),
            "territoires": sorted(territoires, key=lambda t: t["name"]),
            "scope": {"province_id": viewer.province_id, "area_id": viewer.area_id}}


@router.get("/pyramid")
def pyramid(area: Area = Depends(filters)):
    """Registered people by age group and sex; males negative for the left side of the chart.

    Parents' ages come from their birth year (the view holds no full birth date), so they
    may be one year off. People with no birth date or a sex other than M/F are left out.
    """
    w, params = area.where()
    with engine.connect() as conn:
        rows = conn.execute(text(f"""
            SELECT gender, age, count(*) AS n FROM (
                SELECT gender, extract(year FROM current_date)::int - birth_year AS age
                FROM family.v_stats_parents WHERE birth_year IS NOT NULL AND gender IN ('M', 'F') AND {w}
                UNION ALL
                SELECT gender, extract(year FROM age(current_date, birth_date))::int AS age
                FROM family.v_stats_births WHERE status = 'VALIDATED' AND gender IN ('M', 'F') AND {w}
            ) people GROUP BY gender, age
        """), params).mappings().all()
    counts = {label: {"M": 0, "F": 0} for label, _, _ in AGE_BUCKETS}
    for r in rows:
        age = max(r["age"], 0)
        label = next(label for label, lo, hi in AGE_BUCKETS if lo <= age <= hi)
        counts[label][r["gender"]] += r["n"]
    return [{"ageGroup": label, "male": -counts[label]["M"], "female": counts[label]["F"], "maleRaw": counts[label]["M"]}
            for label, _, _ in AGE_BUCKETS]


@router.get("/map")
def province_map(viewer: Viewer = Depends(current_viewer)):
    """Registered population per province, for the choropleth map."""
    w, params = Area(viewer.province_id, viewer.area_id).where("g")
    with engine.connect() as conn:
        rows = conn.execute(text(f"""
            SELECT DISTINCT g.province_id AS id, g.province_code AS code, g.province_name,
                   (SELECT count(*) FROM family.v_stats_parents p
                    WHERE p.province_id = g.province_id AND p.gender IN ('M', 'F')) AS parents_count,
                   (SELECT count(*) FROM family.v_stats_births b
                    WHERE b.province_id = g.province_id AND b.status = 'VALIDATED') AS children_count
            FROM clinics.v_geo g WHERE {w} ORDER BY g.province_name
        """), params).mappings().all()
    return [{**r, "id": str(r["id"]), "population": r["parents_count"] + r["children_count"]} for r in rows]


@router.get("/map/territories")
def territory_map(viewer: Viewer = Depends(current_viewer)):
    """Registered population per territory (and city with its own outline), keyed by OCHA p-code
    for the territory map (decision 0003). Parents are counted where their address gives a
    territory or city; children by the area of their clinic."""
    w, params = Area(viewer.province_id, viewer.area_id).where("g")
    with engine.connect() as conn:
        rows = conn.execute(text(f"""
            SELECT g.area_id, g.area_pcode AS pcode, g.area_name AS name, g.area_kind AS kind,
                   g.province_id, g.province_name,
                   (SELECT count(*) FROM family.v_stats_parents p
                    WHERE p.area_id = g.area_id AND p.gender IN ('M', 'F')) AS parents_count,
                   (SELECT count(*) FROM family.v_stats_births b
                    WHERE b.area_id = g.area_id AND b.status = 'VALIDATED') AS children_count
            FROM clinics.v_geo g WHERE g.area_pcode IS NOT NULL AND {w} ORDER BY g.area_pcode
        """), params).mappings().all()
    return [{**r, "province_id": str(r["province_id"]), "population": r["parents_count"] + r["children_count"]}
            for r in rows]


def area_rows(conn, area: Area):
    w, params = area.where("g")
    return conn.execute(text(f"""
        SELECT g.province_name, g.area_name, g.area_kind,
               (SELECT count(*) FROM family.v_stats_parents p WHERE p.area_id = g.area_id AND p.gender = 'M') AS hommes,
               (SELECT count(*) FROM family.v_stats_parents p WHERE p.area_id = g.area_id AND p.gender = 'F') AS femmes,
               (SELECT count(*) FROM family.v_stats_births b WHERE b.area_id = g.area_id AND b.status = 'VALIDATED') AS enfants
        FROM clinics.v_geo g WHERE {w} ORDER BY g.province_name, g.area_name
    """), params).mappings().all()


@router.get("/export")
def export(format: Optional[str] = None, area: Area = Depends(filters), viewer: Viewer = Depends(current_viewer)):
    """Per territory/city figures. CSV when format=csv (UTF-8 with BOM, opens in Excel), JSON otherwise.

    Parents are counted per area only when their address has a territory or city;
    the KPI totals also include parents known only by province.
    """
    with engine.begin() as conn:
        rows = [{"Province": r["province_name"], "Territoire / Ville": r["area_name"],
                 "Type": "Ville" if r["area_kind"] == "CITY" else "Territoire",
                 "Hommes": r["hommes"], "Femmes": r["femmes"], "Enfants": r["enfants"],
                 "Population": r["hommes"] + r["femmes"] + r["enfants"]} for r in area_rows(conn, area)]
        # Data leaving the system is audited.
        conn.execute(text("""
            INSERT INTO audit.events (service, actor_type, actor_id, actor_username, action, result,
                                      ip_address, user_agent, new_values)
            VALUES ('statistics', :actor_type, :id, :username, 'STATS_EXPORT', 'SUCCESS', :ip, :ua, CAST(:details AS jsonb))
        """), {"actor_type": viewer.account_type, "id": viewer.id, "username": viewer.username, "ip": viewer.ip, "ua": viewer.user_agent,
               "details": json.dumps({"format": format or "json", "province_id": area.province_id,
                                      "area_id": area.area_id, "rows": len(rows)})})
    if format != "csv":
        return rows
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=["Province", "Territoire / Ville", "Type", "Hommes", "Femmes", "Enfants", "Population"])
    writer.writeheader()
    writer.writerows(rows)
    filename = f"statistiques_demographiques_{date.today().isoformat()}.csv"
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
