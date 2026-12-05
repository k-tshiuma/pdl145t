# 0004 — Definition of "population" in Statistics

Date: 2026-12-05 · Status: accepted

**Population = registered parents + registered children.**

- **Registered parents:** every parent record with sex M or F, counted as men or women.
  A parent is placed by their address (territory, city or province).
- **Registered children:** children of **validated** births. Abandoned drafts do not
  count. A child is placed by the area of the clinic where the birth was registered.

This is a count of people known to the system, not a census estimate of the whole
population. It is the definition the Statistics service already used
(`statistics/backend/app/stats.py`), so no figures change.
