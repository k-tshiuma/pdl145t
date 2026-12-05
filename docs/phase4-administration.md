# Phase 4 — Administration module

Admins now manage clinics, staff and admin accounts from a web interface, and every
action is recorded in the audit log. New accounts get a one-time password that must be
changed at first login, in both the admin UI and Births.

| Part | Where | Port |
| --- | --- | --- |
| Admin API | `admin/backend/app/routers/` (`/api/admin/*`) | 3003 (same service as login) |
| Admin UI | `admin/frontend` (React 18, Vite, Tailwind; Births design system) | 5175 |

Setup: `cd admin/frontend && npm install`, then `.claude/skills/run-pdl145t/start.sh`
starts everything. Sign in as `admin.national.test` / `Test1234!`.

## Who can do what

| Action | Super admin | Admin | Auditor |
| --- | --- | --- | --- |
| See clinics and staff | All | Own zone | All |
| Create, edit, (de)activate clinics and staff; reassign; reset password; unlock | Yes | Own zone | — |
| Delete a clinic or staff account (only if nothing refers to it) | Yes | — | — |
| See admin accounts | Yes | — | Yes |
| Create, edit, change role, (de)activate, reset, delete admins | Yes (not their own account) | — | — |
| Audit log | Everything + integrity check | Own actions | Everything + integrity check |

"Own zone" is the province or territory/city set on the admin account; an admin without
one manages the whole country. A clinic or account still referred to (staff history,
registered births) cannot be deleted: deactivate it instead.

## Behaviour

- **One-time passwords:** 12 random characters (`Hk7p-Rm4t-Qw2z`), shown once to the
  admin who created or reset the account. The account gets no session until the password
  is changed (`POST /api/auth/change-password`). Policy: at least 10 characters, not a
  common password, not containing the username.
- **Immediate effect:** deactivating an account or changing its clinic or role ends its
  sessions. Admin rights are re-read on every request, so a role change or deactivation
  applies at once; staff lose access within 15 minutes at most (access-token lifetime).
- **Deactivated clinic:** its staff can no longer sign in.
- **Assignments** keep their history: a reassignment ends the current one today.
- **Audit:** every change records who, what, and the old and new values. Passwords and
  hashes are never written to the log.

## Verification (2026-12-05)

- API: 39 pytest tests against PostgreSQL (role matrix, zones, first-login flow,
  reassignment, deactivation, deletion rules, audit visibility and contents). Breaking the
  zone rule on purpose made exactly the 3 zone tests fail.
- Browser (`tests/e2e/phase4_admin_ui.mjs`, 13/13): an admin creates a clinic in Goma and a
  nurse, the nurse signs into Births with the one-time password and must change it, and
  the audit log shows each step with the chain intact.

## Known gaps

- The deny list of common passwords is small; checking against a breached-password list
  is a later improvement.
- The usernames rule across admins and staff is enforced by a trigger; two accounts
  created at the same instant with the same name could both pass (very unlikely; a
  shared unique index would close it).
- The admin UI is built for desktop and tablet; phone layouts were not checked.
- Civil registrars can be created and assigned, but their legal-validation screen does
  not exist yet.
