# 0002 — Births moves to central login when it moves to PostgreSQL

Date: 2026-12-05 · Status: accepted

## Context

Births checks passwords itself, reading `users.password_hash`. In PostgreSQL, password
hashes live in `personnel.staff`, which the `bcs_births` role cannot read by design
(it sees only `personnel.v_staff_directory`).

## Decision

Phase 3 (Births on PostgreSQL) and the login part of Phase 4 (central authentication)
ship together. Births never reads password hashes: it verifies tokens issued by the
Administration service. `bcs_births` keeps its current grants.

Rejected: a temporary `SELECT` grant on `personnel.staff` for `bcs_births`. It would
widen access to credentials for a stopgap that has to be removed later.

## Consequences

- The central auth endpoints (login, refresh, logout) are built before the Births cutover.
  The rest of the Administration module (admin, personnel and clinic management, UI)
  can follow after.
- Revised order: Phase 3 = auth service + Births on PostgreSQL with central login;
  Phase 4 = Administration module; Phase 5 = Statistics in Python.
- Rollback of the cutover restores both the SQLite database and Births' own login.
