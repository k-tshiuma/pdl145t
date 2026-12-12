"""Expected figures are computed here from the base tables (family.parents, births,
children, clinics), independently of the v_stats_* views the service reads."""
import csv
import io

import pytest

PARENTS = """SELECT count(*) FROM family.parents p LEFT JOIN clinics.areas a ON a.id = p.territory_id
             WHERE p.gender = %s AND (%s::uuid IS NULL OR coalesce(p.province_id, a.province_id) = %s::uuid)"""
CHILDREN = """SELECT count(*) FROM family.births b JOIN clinics.clinics c ON c.id = b.health_center_id
              JOIN clinics.areas a ON a.id = c.area_id
              WHERE b.status = 'VALIDATED' AND (%s::uuid IS NULL OR a.province_id = %s::uuid)"""


def expected_kpi(owner, province=None):
    men = owner.execute(PARENTS, ("M", province, province)).fetchone()[0]
    women = owner.execute(PARENTS, ("F", province, province)).fetchone()[0]
    children = owner.execute(CHILDREN, (province, province)).fetchone()[0]
    return {"population_totale": men + women + children, "hommes": men, "femmes": women, "enfants": children}


# ── Access ──────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("claims,status", [
    ({"role": "SUPER_ADMIN"}, 200),
    ({"role": "ADMIN"}, 200),
    ({"role": "AUDITOR"}, 200),
    ({"typ": "staff", "role": "NURSE"}, 403),
    ({"typ": "staff", "role": "MAID"}, 403),
    ({"typ": "staff", "role": "DOCTOR", "province_id": "e731b573-d493-4329-98cd-e8ca4b1a9db8"}, 200),
    ({"typ": "staff", "role": "DOCTOR"}, 403),  # no assignment, no province
    ({"role": "SUPER_ADMIN", "expired": True}, 401),
])
def test_who_can_see_statistics(client, as_role, claims, status):
    assert client.get("/api/stats/kpi", headers=as_role(**claims)).status_code == status


def test_token_required_and_signature_checked(client, as_role):
    assert client.get("/api/stats/kpi").status_code == 401
    forged = as_role()["Authorization"][:-6] + "AAAAAA"
    assert client.get("/api/stats/kpi", headers={"Authorization": forged}).status_code == 401


# ── Figures ─────────────────────────────────────────────────────────────────────

def test_national_kpi_matches_base_tables(client, as_role, owner, bukavu_data):
    assert client.get("/api/stats/kpi", headers=as_role()).json() == expected_kpi(owner)


def test_province_filter_counts_parents_by_address_and_children_by_clinic(client, as_role, owner, geo, bukavu_data):
    got = client.get(f"/api/stats/kpi?province_id={geo['sud_kivu']}", headers=as_role()).json()
    assert got == expected_kpi(owner, geo["sud_kivu"])
    # The province-only father counts in the province; the draft birth does not count.
    assert got == {"population_totale": 3, "hommes": 1, "femmes": 1, "enfants": 1}


def test_city_filter(client, as_role, bukavu_data):
    got = client.get("/api/stats/kpi?territory_id=v-bukavu", headers=as_role()).json()
    assert got == {"population_totale": 2, "hommes": 0, "femmes": 1, "enfants": 1}


def test_bad_filters(client, as_role, geo):
    h = as_role()
    assert client.get("/api/stats/kpi?territory_id=nowhere", headers=h).status_code == 404
    assert client.get(f"/api/stats/kpi?province_id={geo['kinshasa']}&territory_id=v-bukavu", headers=h).status_code == 400
    assert client.get("/api/stats/kpi?province_id=not-a-uuid", headers=h).status_code == 400


def test_pyramid_totals_and_exclusions(client, as_role, bukavu_data):
    # Empty filters (sent by the dashboard for "all") mean no filter.
    rows = client.get("/api/stats/pyramid?province_id=&territory_id=", headers=as_role()).json()
    assert [r["ageGroup"] for r in rows] == ["65+", "55-64", "45-54", "35-44", "25-34", "15-24", "05-14", "00-04"]
    assert all(r["male"] == -r["maleRaw"] and r["female"] >= 0 for r in rows)
    sk = client.get("/api/stats/pyramid?territory_id=v-bukavu", headers=as_role()).json()
    by_group = {r["ageGroup"]: (r["maleRaw"], r["female"]) for r in sk}
    # Mother born 1990 → 35-44 or 25-34 depending on the year; baby girl → 00-04; draft not counted.
    assert by_group["00-04"] == (0, 1)
    assert sum(f for _, f in by_group.values()) == 2 and sum(m for m, _ in by_group.values()) == 0


def test_father_without_birth_date_not_put_in_youngest_group(client, as_role, geo, bukavu_data):
    rows = client.get(f"/api/stats/pyramid?province_id={geo['sud_kivu']}", headers=as_role()).json()
    assert sum(r["maleRaw"] for r in rows) == 0  # the only man has no birth date


def test_map_population_per_province(client, as_role, owner, geo, bukavu_data):
    rows = {r["province_name"]: r for r in client.get("/api/stats/map", headers=as_role()).json()}
    assert len(rows) == 26
    sk = rows["Sud-Kivu"]
    assert (sk["parents_count"], sk["children_count"], sk["population"]) == (2, 1, 3)
    assert sk["population"] == expected_kpi(owner, geo["sud_kivu"])["population_totale"]


def test_geo_lists_provinces_with_territories_and_cities(client, as_role):
    data = client.get("/api/stats/geo", headers=as_role()).json()
    assert len(data["provinces"]) == 26 and len(data["territoires"]) == 146 + 33
    assert {"id": "v-goma", "name": "Goma", "kind": "CITY"}.items() <= next(
        t for t in data["territoires"] if t["id"] == "v-goma").items()


# ── Zones ───────────────────────────────────────────────────────────────────────

def test_province_scoped_admin(client, as_role, geo, bukavu_data):
    h = as_role(role="ADMIN", province_id=geo["sud_kivu"])
    assert client.get("/api/stats/kpi", headers=h).json()["population_totale"] == 3  # defaults to its province
    assert client.get(f"/api/stats/kpi?province_id={geo['kinshasa']}", headers=h).status_code == 403
    assert client.get("/api/stats/kpi?territory_id=ks01c1", headers=h).status_code == 403
    assert client.get("/api/stats/kpi?territory_id=v-bukavu", headers=h).status_code == 200
    assert [p["province_name"] for p in client.get("/api/stats/map", headers=h).json()] == ["Sud-Kivu"]
    assert {p["province_name"] for p in client.get("/api/stats/geo", headers=h).json()["provinces"]} == {"Sud-Kivu"}


def test_area_scoped_admin(client, as_role, geo, bukavu_data):
    h = as_role(role="ADMIN", province_id=geo["sud_kivu"], area_id="v-bukavu")
    assert client.get("/api/stats/kpi", headers=h).json() == {"population_totale": 2, "hommes": 0, "femmes": 1, "enfants": 1}
    assert client.get("/api/stats/kpi?territory_id=sk03r2", headers=h).status_code == 403
    assert [t["id"] for t in client.get("/api/stats/geo", headers=h).json()["territoires"]] == ["v-bukavu"]


def test_doctor_sees_own_province_only(client, as_role, owner, geo, bukavu_data):
    h = as_role(typ="staff", role="DOCTOR", province_id=geo["sud_kivu"], area_id="v-bukavu", clinic_id="x")
    assert client.get("/api/stats/kpi", headers=h).json() == expected_kpi(owner, geo["sud_kivu"])  # whole province
    assert client.get(f"/api/stats/kpi?province_id={geo['kinshasa']}", headers=h).status_code == 403
    assert client.get("/api/stats/kpi?territory_id=sk03r2", headers=h).status_code == 200
    assert [p["province_name"] for p in client.get("/api/stats/map", headers=h).json()] == ["Sud-Kivu"]
    before = owner.execute("SELECT count(*) FROM audit.events WHERE action = 'STATS_EXPORT' AND actor_type = 'STAFF'").fetchone()[0]
    assert client.get("/api/stats/export?format=csv", headers=h).status_code == 200
    after = owner.execute("SELECT count(*) FROM audit.events WHERE action = 'STATS_EXPORT' AND actor_type = 'STAFF'").fetchone()[0]
    assert after == before + 1


def test_geo_names_the_viewers_zone(client, as_role, geo):
    """The dashboard titles itself with this zone instead of "nationale"."""
    def scope(**claims):
        return client.get("/api/stats/geo", headers=as_role(**claims)).json()["scope"]
    assert scope() == {"province_id": None, "area_id": None}
    # A doctor sees their clinic's whole province: the area claim does not narrow it.
    assert scope(typ="staff", role="DOCTOR", province_id=geo["sud_kivu"], area_id="v-bukavu") == \
        {"province_id": geo["sud_kivu"], "area_id": None}
    assert scope(role="ADMIN", province_id=geo["sud_kivu"], area_id="v-bukavu") == \
        {"province_id": geo["sud_kivu"], "area_id": "v-bukavu"}


def test_scope_claims_ignored_for_super_admin(client, as_role, geo, owner):
    h = as_role(role="SUPER_ADMIN", province_id=geo["sud_kivu"])
    assert client.get("/api/stats/kpi", headers=h).json() == expected_kpi(owner)


# ── Export ──────────────────────────────────────────────────────────────────────

def test_csv_export_and_audit(client, as_role, owner, geo, bukavu_data):
    before = owner.execute("SELECT count(*) FROM audit.events WHERE action = 'STATS_EXPORT'").fetchone()[0]
    r = client.get(f"/api/stats/export?format=csv&province_id={geo['sud_kivu']}", headers=as_role())
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.content.startswith("﻿".encode())
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert {row["Province"] for row in rows} == {"Sud-Kivu"} and len(rows) == 9  # 8 territories + Bukavu
    bukavu = next(row for row in rows if row["Territoire / Ville"] == "Bukavu")
    assert (bukavu["Type"], bukavu["Femmes"], bukavu["Enfants"], bukavu["Population"]) == ("Ville", "1", "1", "2")
    after = owner.execute("SELECT count(*) FROM audit.events WHERE action = 'STATS_EXPORT'").fetchone()[0]
    assert after == before + 1
    assert owner.execute("SELECT audit.verify_chain()").fetchone()[0] is None


def test_service_role_cannot_reach_identities(owner):
    """The bcs_stats database role itself is refused names and national IDs."""
    import psycopg
    import bcs_db
    with psycopg.connect(bcs_db.conninfo("bcs_stats")) as conn:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT first_names, nin FROM family.parents")


# ── Territory map (decision 0003) ───────────────────────────────────────────────

def test_territory_map_counts_by_pcode(client, as_role, owner, bukavu_data):
    rows = client.get("/api/stats/map/territories", headers=as_role()).json()
    with_pcode = owner.execute("SELECT count(*) FROM clinics.areas WHERE pcode IS NOT NULL").fetchone()[0]
    assert len(rows) == with_pcode and with_pcode >= 146
    assert len({r["pcode"] for r in rows}) == len(rows)
    by_area = {r["area_id"]: r for r in rows}
    bukavu = by_area.get("v-bukavu")
    if bukavu:  # Bukavu has its own OCHA outline
        assert (bukavu["parents_count"], bukavu["children_count"], bukavu["population"]) == (1, 1, 2)
    total = sum(r["children_count"] for r in rows)
    validated_with_outline = owner.execute(
        "SELECT count(*) FROM family.births b JOIN clinics.clinics c ON c.id = b.health_center_id "
        "JOIN clinics.areas a ON a.id = c.area_id WHERE b.status = 'VALIDATED' AND a.pcode IS NOT NULL").fetchone()[0]
    assert total == validated_with_outline


def test_territory_map_respects_zone(client, as_role, geo):
    rows = client.get("/api/stats/map/territories", headers=as_role(role="ADMIN", province_id=geo["sud_kivu"])).json()
    assert rows and {r["province_name"] for r in rows} == {"Sud-Kivu"}
    doctor = as_role(typ="staff", role="DOCTOR", province_id=geo["kinshasa"])
    assert {r["province_name"] for r in client.get("/api/stats/map/territories", headers=doctor).json()} == {"Kinshasa"}


# ── Analytics endpoint ──────────────────────────────────────────────────────────

def test_analytics_matches_kpi_and_filters(client, as_role):
    h = as_role()
    kpi = client.get("/api/stats/kpi", headers=h).json()
    data = client.get("/api/stats/analytics", headers=h).json()
    assert data["kpi"]["population_totale"] == kpi["population_totale"]
    assert data["kpi"]["hommes"] == kpi["hommes"]
    assert data["kpi"]["femmes"] == kpi["femmes"]
    assert data["kpi"]["enfants"] == kpi["enfants"]
    assert data["kpi"]["naissances_periode"] == kpi["enfants"]
    assert data["kpi"]["garcons"] + data["kpi"]["filles"] <= kpi["enfants"]
    assert sum(r["total"] for r in data["births_by_year"]) == data["kpi"]["naissances_periode"]

    # Year range filter narrows period births while preserving valid bounds
    if data["year_bounds"]["max_year"]:
        y = data["year_bounds"]["max_year"]
        sub = client.get(f"/api/stats/analytics?year_from={y}&year_to={y}", headers=h).json()
        assert [r["year"] for r in sub["births_by_year"]] == [y]
        assert sub["kpi"]["naissances_periode"] == sub["births_by_year"][0]["total"]

    # Invalid year window rejected
    assert client.get("/api/stats/analytics?year_from=2025&year_to=2020", headers=h).status_code == 400


def test_analytics_respects_rbac_and_zone(client, as_role, geo):
    assert client.get("/api/stats/analytics").status_code == 401
    assert client.get("/api/stats/analytics", headers=as_role(typ="staff", role="NURSE")).status_code == 403
    h_doc = as_role(typ="staff", role="DOCTOR", province_id=geo["kinshasa"])
    r = client.get("/api/stats/analytics", headers=h_doc)
    assert r.status_code == 200
    assert {a["province_name"] for a in r.json()["area_table"]} == {"Kinshasa"}
    assert client.get(f"/api/stats/analytics?province_id={geo['sud_kivu']}", headers=h_doc).status_code == 403
