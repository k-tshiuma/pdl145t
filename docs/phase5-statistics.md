# Phase 5 — Statistics in Python

The Statistics backend is now a Python (FastAPI) service on port 3002 with the same
`/api/stats` endpoints as before, so the dashboard needed only small changes. It reads
PostgreSQL through the de-identified views only (`family.v_stats_*`, `clinics.v_geo`) as
the `bcs_stats` role, which cannot read names, national IDs or contact details.
Its own login is gone: users sign in through the central login service.

| Part | Where |
| --- | --- |
| Service | `statistics/backend/app/` (`stats.py` holds the queries) |
| Tests | `statistics/backend/tests/` (25 tests) |
| Old → new comparison | `tests/contract/stats_parity.py` → `docs/phase5-stats-parity.md` |
| Legacy Node service | `statistics/backend-node-legacy/` (kept for the comparison; remove in Phase 6) |

Setup:
```sh
cd statistics/backend
python -m venv .venv && .venv/Scripts/python -m pip install -r requirements.txt
.venv/Scripts/uvicorn app.main:app --port 3002
```
The frontend (`npx vite --port 5174`) proxies `/api/auth` to 3003 and `/api` to 3002.

## Who can see statistics

Super admins, admins, auditors and doctors (decision 0003). An admin limited to a
province, territory or city sees only that zone; a doctor sees their clinic's province.
Other filters are refused (403) and the province list and map show only that zone.
Nurses, maids and civil registrars are refused.

## Figures

- **Population** = registered men + registered women (parents, by sex) + registered
  children. This is the definition the previous service used; what "population" should
  mean for the ministry is still an open question.
- **Children** come from **validated** births only; abandoned drafts no longer count.
- **Geography:** parents are placed by their address (territory, city or province);
  children by the area of the clinic where they were registered. Province and territory
  filters now work: the old service always returned 0 children for them.
- **Age pyramid:** parents' ages come from their birth year (the views hold no full birth
  date) and may be one year off. People with no birth date or a sex other than M/F are
  left out; before, parents with no birth date were counted as aged 0.
- **Map** (decision 0003): territories coloured by registered population, keyed by OCHA
  p-code (`GET /api/stats/map/territories`), with province outlines. `GET /api/stats/map`
  (per province) is kept for compatibility.
- **CSV export:** one row per territory and city (Hommes, Femmes, Enfants, Population),
  UTF-8 so accents open correctly in Excel. Every export is recorded in the audit log.

## Verification (2026-12-05)

- 20 tests against PostgreSQL; expected figures are computed from the base tables,
  independently of the views the service reads.
- Old and new services on the same data: national figures and the age pyramid are
  identical; every other difference is listed with its reason in `docs/phase5-stats-parity.md`.
- Browser: `admin.national.test` signs in through the central login and the dashboard
  shows 26 provinces, the figures and the pyramid.

## Known gaps

- Parents with only a province in their address count in the KPIs but not on the
  territory map; neither do cities without their own OCHA outline.
- In the age pyramid, the men's bar is drawn in the women's colour (existing chart code).
- Statistics is read through views, so a scoped admin's zone is taken from their token,
  valid for 15 minutes after a change.
