# 0001 — Phase 1 decisions

Date: 2026-12-05 · Status: accepted · Plan: https://claude.ai/artifact/4TQc6sUtAKwo74Y1xTYQXN

All current data is test data (confirmed by the project owner), so these decisions
shape the new schema without any real records to preserve.

## 1. Role model

Seven roles in the new system. Doctor, Nurse and Maid come from the brief; Auditor and
Civil Registrar are kept from the current system because no new role covers them.

| New role | Schema | Scope | Replaces (current role) |
| --- | --- | --- | --- |
| SUPER_ADMIN | admin | national | ADMIN_NATIONAL |
| ADMIN | admin | national, province or territory | ADMIN_PROVINCIAL, SUPERVISEUR_ZONE |
| AUDITOR | admin | national, read-only | AUDITEUR |
| DOCTOR | personnel | one clinic | — (new) |
| NURSE | personnel | one clinic | AGENT_SANTE, SAGE_FEMME |
| MAID | personnel | one clinic | — (new) |
| CIVIL_REGISTRAR | personnel | one territory (no clinic) | OFFICIER_ETAT_CIVIL |

An ADMIN with a province or territory scope can manage only clinics and personnel inside it.

## 2. Maids

A maid can create and edit **draft** registrations for their own clinic. Only a doctor or
nurse can confirm a registration and generate its certificate.

## 3. Legal validation

Only a CIVIL_REGISTRAR can set a certificate's `legal_status` to `LEGALLY_VALIDATED`,
and only for births registered in clinics inside their territory. Clinic staff issue
certificates with `legal_status = PRE_REGISTRATION`.

## 4. Geography

Canonical hierarchy: 26 provinces → territories **or cities (villes)** → clinics.
A clinic belongs to exactly one territory or one city; both sit directly under a province.
The 146 territories come from the Excel import (145 territories plus Kinshasa). Built by `database/etl/transform_geo.py` into
`database/etl/reference/`.

Findings while building it:

- The seeded `provinces` table has two pairs of names swapped relative to their IDs
  (Bas-Uélé ↔ Tshopo, Mongala ↔ Nord-Ubangi). The Excel-imported `province` and
  `territoire` tables are correct; the script uses their assignment with the seed's
  accented spellings. The running apps still show the swapped names until the migration.
- Bukavu and Lubumbashi are cities, not territories, so they are not in the 146.
  Their two test clinics are mapped **provisionally** to Kabare and Kipushi.
- **Decision:** cities are a geographic level alongside territories. No official city
  list is in the project yet; it must be sourced (with a citation) in Phase 2, and the
  two provisional clinics are then re-linked to Bukavu and Lubumbashi.

## 5. Parent model

Children keep `father_id` and `mother_id` with the existing "unknown" flags and reasons,
matching the certificate and civil-registry forms. The image's Parent 1 / Parent 2 model
is not adopted.
