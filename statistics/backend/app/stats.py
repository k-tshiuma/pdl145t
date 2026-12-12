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


@router.get("/analytics")
def analytics(
    year_from: Optional[int] = Query(None, ge=1900, le=2100),
    year_to: Optional[int] = Query(None, ge=1900, le=2100),
    area: Area = Depends(filters),
):
    """Comprehensive statistical indicators computed strictly from the de-identified views.

    Respects the viewer's geographic zone (national, province, or territory/city) via `filters`
    and optional birth-year window (`year_from`..`year_to`).
    """
    if year_from is not None and year_to is not None and year_from > year_to:
        raise ApiError(400, "VALIDATION_ERROR", "L'année de début ne peut pas dépasser l'année de fin")

    w, base_params = area.where()
    wg, geo_params = area.where("g")
    wb, birth_params = area.where("b")

    year_conds = ["TRUE"]
    year_params = dict(birth_params)
    if year_from is not None:
        year_conds.append("extract(year FROM b.birth_date)::int >= :year_from")
        year_params["year_from"] = year_from
    if year_to is not None:
        year_conds.append("extract(year FROM b.birth_date)::int <= :year_to")
        year_params["year_to"] = year_to
    wy = " AND ".join(year_conds)

    with engine.connect() as conn:
        # 1. Core KPI totals (exact match with /kpi) + period births by gender
        kpi = kpi_counts(conn, area)
        period_row = conn.execute(text(f"""
            SELECT
                count(*) AS total,
                count(*) FILTER (WHERE b.gender = 'M') AS boys,
                count(*) FILTER (WHERE b.gender = 'F') AS girls,
                count(*) FILTER (WHERE b.birth_type = 'SINGLE') AS single_births,
                count(*) FILTER (WHERE b.birth_type <> 'SINGLE') AS multiple_births,
                count(DISTINCT b.clinic_id) AS active_clinics,
                count(DISTINCT b.area_id) AS active_areas,
                count(DISTINCT b.province_id) AS active_provinces
            FROM family.v_stats_births b
            WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
        """), year_params).mappings().one()

        # Overall year bounds for this geographic area (unfiltered by year)
        bounds_row = conn.execute(text(f"""
            SELECT
                min(extract(year FROM b.birth_date)::int) AS min_year,
                max(extract(year FROM b.birth_date)::int) AS max_year
            FROM family.v_stats_births b
            WHERE b.status = 'VALIDATED' AND {wb}
        """), birth_params).mappings().one()

        # Total clinics & areas in scope
        totals_row = conn.execute(text(f"""
            SELECT
                (SELECT count(*) FROM clinics.v_geo g WHERE {wg}) AS total_areas,
                (SELECT count(*) FROM clinics.v_clinics c WHERE c.status = 'ACTIVE' AND {area.where('c')[0]}) AS total_clinics
        """), geo_params).mappings().one()

        # 2. Births by year (within selected year window)
        yearly_rows = conn.execute(text(f"""
            SELECT
                extract(year FROM b.birth_date)::int AS year,
                count(*) AS total,
                count(*) FILTER (WHERE b.gender = 'M') AS boys,
                count(*) FILTER (WHERE b.gender = 'F') AS girls,
                count(*) FILTER (WHERE b.birth_type = 'SINGLE') AS single,
                count(*) FILTER (WHERE b.birth_type <> 'SINGLE') AS multiple
            FROM family.v_stats_births b
            WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
            GROUP BY 1
            ORDER BY 1
        """), year_params).mappings().all()

        births_by_year = []
        prev_total = None
        for r in yearly_rows:
            tot = int(r["total"])
            yoy = round(((tot - prev_total) / prev_total) * 100, 1) if (prev_total and prev_total > 0) else None
            births_by_year.append({
                "year": int(r["year"]),
                "total": tot,
                "boys": int(r["boys"]),
                "girls": int(r["girls"]),
                "single": int(r["single"]),
                "multiple": int(r["multiple"]),
                "yoy_growth_pct": yoy,
            })
            prev_total = tot

        # 3. Birth types breakdown
        birth_type_rows = conn.execute(text(f"""
            SELECT coalesce(b.birth_type, 'OTHER') AS birth_type, count(*) AS count
            FROM family.v_stats_births b
            WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
            GROUP BY 1
            ORDER BY count DESC
        """), year_params).mappings().all()
        type_labels = {
            "SINGLE": "Naissance simple",
            "TWIN": "Jumeaux",
            "TRIPLET": "Triplés",
            "MULTIPLE": "Naissance multiple",
        }
        birth_types = [
            {"key": r["birth_type"], "name": type_labels.get(r["birth_type"], r["birth_type"]), "count": int(r["count"])}
            for r in birth_type_rows
        ]

        # 4. Area breakdown (territories & cities in scope, with period births & all parents)
        area_stats_rows = conn.execute(text(f"""
            WITH p_counts AS (
                SELECT area_id,
                       count(*) FILTER (WHERE gender = 'M') AS hommes,
                       count(*) FILTER (WHERE gender = 'F') AS femmes
                FROM family.v_stats_parents
                WHERE {w} AND area_id IS NOT NULL
                GROUP BY area_id
            ),
            b_counts AS (
                SELECT b.area_id,
                       count(*) AS enfants,
                       count(*) FILTER (WHERE b.gender = 'M') AS garcons,
                       count(*) FILTER (WHERE b.gender = 'F') AS filles,
                       count(DISTINCT b.clinic_id) AS active_clinics
                FROM family.v_stats_births b
                WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
                GROUP BY b.area_id
            ),
            c_counts AS (
                SELECT c.area_id, count(*) AS clinics_count
                FROM clinics.v_clinics c
                WHERE c.status = 'ACTIVE' AND {area.where('c')[0]}
                GROUP BY c.area_id
            )
            SELECT g.area_id, g.area_name, g.area_kind, g.province_id, g.province_name,
                   coalesce(p.hommes, 0) AS hommes,
                   coalesce(p.femmes, 0) AS femmes,
                   coalesce(b.enfants, 0) AS enfants,
                   coalesce(b.garcons, 0) AS garcons,
                   coalesce(b.filles, 0) AS filles,
                   coalesce(b.active_clinics, 0) AS active_clinics,
                   coalesce(c.clinics_count, 0) AS clinics_count
            FROM clinics.v_geo g
            LEFT JOIN p_counts p ON p.area_id = g.area_id
            LEFT JOIN b_counts b ON b.area_id = g.area_id
            LEFT JOIN c_counts c ON c.area_id = g.area_id
            WHERE {wg}
        """), {**base_params, **year_params}).mappings().all()

        area_table = []
        for r in area_stats_rows:
            hommes = int(r["hommes"])
            femmes = int(r["femmes"])
            enfants = int(r["enfants"])
            parents = hommes + femmes
            pop = parents + enfants
            area_table.append({
                "area_id": r["area_id"],
                "area_name": r["area_name"],
                "area_kind": r["area_kind"],
                "province_id": str(r["province_id"]),
                "province_name": r["province_name"],
                "hommes": hommes,
                "femmes": femmes,
                "parents": parents,
                "enfants": enfants,
                "garcons": int(r["garcons"]),
                "filles": int(r["filles"]),
                "population": pop,
                "active_clinics": int(r["active_clinics"]),
                "clinics_count": int(r["clinics_count"]),
            })
        area_table.sort(key=lambda x: (-x["population"], x["area_name"]))

        active_areas_list = [a for a in area_table if a["population"] > 0]
        smallest_area = active_areas_list[-1] if active_areas_list else None
        largest_area = active_areas_list[0] if active_areas_list else None

        # Urban (CITY) vs Rural (TERRITORY) breakdown
        urban_pop = sum(a["population"] for a in area_table if a["area_kind"] == "CITY")
        urban_births = sum(a["enfants"] for a in area_table if a["area_kind"] == "CITY")
        rural_pop = sum(a["population"] for a in area_table if a["area_kind"] != "CITY")
        rural_births = sum(a["enfants"] for a in area_table if a["area_kind"] != "CITY")
        area_kind_donut = [
            {"name": "Villes (Urbain)", "value": urban_pop, "births": urban_births},
            {"name": "Territoires (Rural)", "value": rural_pop, "births": rural_births},
        ]

        # 5. Top active health centers in scope
        clinic_rows = conn.execute(text(f"""
            SELECT c.id AS clinic_id, c.name AS clinic_name, c.area_id, c.area_name, c.province_name,
                   count(b.birth_id) AS births,
                   count(b.birth_id) FILTER (WHERE b.gender = 'M') AS boys,
                   count(b.birth_id) FILTER (WHERE b.gender = 'F') AS girls
            FROM clinics.v_clinics c
            JOIN family.v_stats_births b ON b.clinic_id = c.id AND b.status = 'VALIDATED'
            WHERE {wb} AND {wy}
            GROUP BY c.id, c.name, c.area_id, c.area_name, c.province_name
            ORDER BY births DESC, c.name ASC
            LIMIT 20
        """), year_params).mappings().all()
        clinic_table = [
            {
                "clinic_id": str(r["clinic_id"]),
                "clinic_name": r["clinic_name"],
                "area_id": r["area_id"],
                "area_name": r["area_name"],
                "province_name": r["province_name"],
                "births": int(r["births"]),
                "boys": int(r["boys"]),
                "girls": int(r["girls"]),
            }
            for r in clinic_rows
        ]

        # 6. Comparative multi-line series (like Reference Image 1 top-right):
        # X-axis = Top 5-6 active territories (or top 5 clinics if filtered to a single territory), ascending by total.
        # Lines = up to 6 representative years in the selected range.
        available_years = [y["year"] for y in births_by_year]
        if len(available_years) <= 6:
            series_years = available_years
        else:
            # Take the 6 most recent years in the selected range for clear year-over-year comparison
            series_years = available_years[-6:]

        comparative_rows = []
        comparative_unit = "area"
        if len(active_areas_list) > 1 and series_years:
            top_areas = active_areas_list[:6]
            top_ids = [a["area_id"] for a in top_areas]
            comp_raw = conn.execute(text(f"""
                SELECT b.area_id AS unit_id,
                       extract(year FROM b.birth_date)::int AS yr,
                       count(*) AS n
                FROM family.v_stats_births b
                WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
                  AND b.area_id = ANY(:ids)
                  AND extract(year FROM b.birth_date)::int = ANY(:yrs)
                GROUP BY 1, 2
            """), {**year_params, "ids": top_ids, "yrs": series_years}).mappings().all()
            by_unit = {a["area_id"]: {} for a in top_areas}
            for r in comp_raw:
                by_unit[r["unit_id"]][int(r["yr"])] = int(r["n"])
            # Ascending order from smallest to largest (mirrors Image 1's ascending curve)
            for a in reversed(top_areas):
                entry = {"label": a["area_name"], "id": a["area_id"], "total": a["enfants"]}
                for y in series_years:
                    entry[f"y{y}"] = by_unit[a["area_id"]].get(y, 0)
                comparative_rows.append(entry)
        elif clinic_table and series_years:
            comparative_unit = "clinic"
            top_clinics = clinic_table[:6]
            top_cids = [c["clinic_id"] for c in top_clinics]
            comp_raw = conn.execute(text(f"""
                SELECT b.clinic_id::text AS unit_id,
                       extract(year FROM b.birth_date)::int AS yr,
                       count(*) AS n
                FROM family.v_stats_births b
                WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
                  AND b.clinic_id::text = ANY(:ids)
                  AND extract(year FROM b.birth_date)::int = ANY(:yrs)
                GROUP BY 1, 2
            """), {**year_params, "ids": top_cids, "yrs": series_years}).mappings().all()
            by_unit = {c["clinic_id"]: {} for c in top_clinics}
            for r in comp_raw:
                by_unit[r["unit_id"]][int(r["yr"])] = int(r["n"])
            for c in reversed(top_clinics):
                short_name = c["clinic_name"] if len(c["clinic_name"]) <= 20 else c["clinic_name"][:18] + "…"
                entry = {"label": short_name, "fullName": c["clinic_name"], "id": c["clinic_id"], "total": c["births"]}
                for y in series_years:
                    entry[f"y{y}"] = by_unit[c["clinic_id"]].get(y, 0)
                comparative_rows.append(entry)

        # 7. Monthly trend (latest 24 months within selected period)
        monthly_rows = conn.execute(text(f"""
            SELECT to_char(b.birth_date, 'YYYY-MM') AS month,
                   count(*) AS total,
                   count(*) FILTER (WHERE b.gender = 'M') AS boys,
                   count(*) FILTER (WHERE b.gender = 'F') AS girls
            FROM family.v_stats_births b
            WHERE b.status = 'VALIDATED' AND {wb} AND {wy}
            GROUP BY 1
            ORDER BY 1 DESC
            LIMIT 24
        """), year_params).mappings().all()
        monthly_trend = [
            {
                "month": r["month"],
                "total": int(r["total"]),
                "boys": int(r["boys"]),
                "girls": int(r["girls"]),
            }
            for r in reversed(monthly_rows)
        ]

    # Composition donut (always reflects real population split)
    composition_donut = [
        {"name": "Garçons (Enfants)", "value": int(period_row["boys"]), "key": "boys"},
        {"name": "Filles (Enfants)", "value": int(period_row["girls"]), "key": "girls"},
        {"name": "Femmes (Parents)", "value": int(kpi["femmes"]), "key": "women"},
        {"name": "Hommes (Parents)", "value": int(kpi["hommes"]), "key": "men"},
    ]

    latest_yr = births_by_year[-1] if births_by_year else None
    prev_yr = births_by_year[-2] if len(births_by_year) >= 2 else None

    return {
        "kpi": {
            **kpi,
            "naissances_periode": int(period_row["total"]),
            "garcons": int(period_row["boys"]),
            "filles": int(period_row["girls"]),
            "naissances_simples": int(period_row["single_births"]),
            "naissances_multiples": int(period_row["multiple_births"]),
        },
        "year_bounds": {
            "min_year": int(bounds_row["min_year"]) if bounds_row["min_year"] is not None else None,
            "max_year": int(bounds_row["max_year"]) if bounds_row["max_year"] is not None else None,
        },
        "summary": {
            "active_provinces": int(period_row["active_provinces"]),
            "active_areas": int(period_row["active_areas"]),
            "total_areas": int(totals_row["total_areas"]),
            "active_clinics": int(period_row["active_clinics"]),
            "total_clinics": int(totals_row["total_clinics"]),
            "smallest_area": smallest_area,
            "largest_area": largest_area,
            "latest_year": latest_yr["year"] if latest_yr else None,
            "latest_year_births": latest_yr["total"] if latest_yr else 0,
            "prev_year_births": prev_yr["total"] if prev_yr else 0,
            "latest_yoy_pct": latest_yr["yoy_growth_pct"] if latest_yr else None,
        },
        "composition_donut": composition_donut,
        "area_kind_donut": area_kind_donut,
        "birth_types": birth_types,
        "births_by_year": births_by_year,
        "comparative": {
            "unit": comparative_unit,
            "years": series_years,
            "rows": comparative_rows,
        },
        "area_table": area_table,
        "clinic_table": clinic_table,
        "monthly_trend": monthly_trend,
    }
