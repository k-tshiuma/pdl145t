# 0003 — Doctors see statistics; the map shows territories

Date: 2026-12-05 · Status: accepted; map built

## 1. Doctors see statistics

Doctors can use the Statistics dashboard, limited to **their clinic's province**, the same
way an admin limited to a province is. Nurses, maids and civil registrars still cannot.
Their exports are audited like everyone else's.

Chosen because it follows the zone rule used elsewhere; switching doctors to national
access is a one-line change in `statistics/backend/app/auth.py`.

## 2. The map shows territories, not cities

City boundaries do not matter for this project; territory boundaries do. The Statistics
map should colour the **territories** (146), not only the 26 provinces.

### Boundary source (approved)

OCHA, *Democratic Republic of the Congo – Subnational Administrative Boundaries*
(COD-AB, version 02, valid from 2026-11-26), on the
[Humanitarian Data Exchange](https://data.humdata.org/dataset/cod-ab-cod).
Licence: CC BY-IGO (attribution required). Level 2 has 165 "Territoire-Ville" units,
with GRID3 / Ministry of Health p-codes.

Match against our reference data (by name and province):

| Ours | Matched | Notes |
| --- | --- | --- |
| 146 territories (incl. Kinshasa) | 146, one OCHA unit each | Beni territory = OCHA "Oïcha" (see below) |
| 33 cities | 19 have their own outline | 10 share a name with a territory and have no separate OCHA unit; Bunia, Isiro, Lumumbaville and Tshikapa have none |
| 165 OCHA units | all 165 matched | 145 territories + 20 cities (Kinshasa counted as a city by OCHA) |

### What was built

- `database/etl/build_territory_map.py` reads only the admin-2 layer straight out of OCHA's
  589 MB archive (about 35 MB, using HTTP range requests), matches it to our areas, and writes:
  - `database/etl/reference/area_pcodes.csv`: our area id → OCHA p-code;
  - `statistics/frontend/public/rdc_territories.geojson` (165 outlines, 0.33 MB) and
    `rdc_provinces_outline.geojson` (26 outlines dissolved from the territories, 0.14 MB),
    simplified to about 1 km, with the attribution in their `metadata`.
- Migration `0003` stores the p-code on `clinics.areas` (unique, `CDnnnn`) and exposes it in
  `clinics.v_geo`. All 146 territories and 19 cities have one.
- In v02 OCHA names the Beni territory after its seat, **Oïcha**; "Beni" is the city. The
  script maps Oïcha (Nord-Kivu) to our Beni territory explicitly.
- `GET /api/stats/map/territories` returns the registered population per p-code, limited to
  the viewer's zone; the dashboard map colours territories, outlines provinces, highlights
  the selected province or territory, and selects a territory on click.

Outlines are simplified one by one, so neighbouring borders can show thin gaps or overlaps
at high zoom. Cities without their own OCHA unit (10 sharing a territory's name, plus Bunia,
Isiro, Lumumbaville and Tshikapa) are not drawn; their figures still count in the dashboard.
