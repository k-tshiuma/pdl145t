# Phase 7 — Offline registration

Clinics can register births without a connection. A confirmed registration is saved on
the device, encrypted, and sent automatically when the connection returns; the server
then issues the system ID and the certificate.

## How it works

```
Summary step ──> encrypted queue on the device (IndexedDB) ──> POST /api/births/sync
                 (always saved here first)                     (at once if online,
                                                                otherwise on reconnection,
                                                                every minute, on "Synchroniser")
```

- **One path, online or offline.** Every registration (parents, child, clinical exam,
  vaccines and care) goes through the queue and `POST /api/births/sync`. Its id is generated
  on the device, so nothing is created on the server before confirmation.
- **Idempotent.** `family.sync_receipts` records each processed registration with its
  result. Sending it twice — a lost reply, two tabs, a retry — gives the same answer and
  one birth.
- **Declaration rule.** The 24-hour limit is measured from the birth to the moment the
  registration was made on the device (with the device's time zone), not to its arrival.
  A device clock running ahead of the server is refused.
- **Roles.** A doctor's or nurse's registration is validated and gets its certificate. A
  maid's is kept as a draft for a doctor or nurse to confirm (decision 0001).
- **Parents.** Search needs the server; offline, parents are entered directly. At sync, a
  new parent whose national ID number already exists is linked to that record; one matching
  another by name and birth date is created and flagged for review. Nothing is merged
  automatically. The same child (same parents, names and day) is refused.
- **Retries.** Network failures are retried with growing delays (30 s up to 30 min);
  coming back online or "Synchroniser maintenant" retries at once. A refused registration
  stays on the device with the server's reason, to retry or delete.

## Security on the device

- The queue is encrypted with AES-GCM, using a key derived from the user's password (PBKDF2-SHA256,
  310 000 rounds). The key is kept in memory only. IndexedDB holds no readable name.
- After a reload the app asks for the password (**Déverrouiller**). It is checked on the
  device, so this works offline — up to **3 days** after the last online sign-in, and up
  to 5 wrong attempts (counted on the device); then an online sign-in is required.
- Logging out keeps unsent registrations, still encrypted, and warns how many there are;
  they are sent at the user's next sign-in. (The plan said "wipe on logout"; keeping them
  encrypted avoids losing births that were never sent.)
- If an administrator resets the password while registrations are waiting, they stay
  encrypted under the old password: the Synchronisation page asks for it to recover them.
  If it is forgotten, they cannot be read — by design.

## The app without a connection

A service worker (`births/frontend/public/sw.js`, production builds only) keeps the app's
HTML, scripts, styles and logo on the device after the first online visit. API responses
are never cached. Fonts come from Google and fall back to system fonts offline.

## Changed along the way

- Clinical exam and vaccine/care data are now saved; before, the screens collected them
  and the confirm call dropped them.
- System IDs use the clinic's province code (e.g. `PDL-SDK-…` in Sud-Kivu); before, every ID
  was `PDL-KIN-…`.
- No empty draft is created on the server when a registration starts.

## Verification (2026-12-06)

- `tests/e2e/phase7_sync.py` — 18/18 against the API: care data saved, idempotency
  (including two simultaneous sends), the 24-hour rule from the device time, device clock
  ahead, national-ID linking, duplicate flags, duplicate child, maid drafts, province
  prefix, a bad record not blocking a batch, receipts, audit chain, PDF.
- `tests/e2e/phase7_offline.mjs` — 15/15 in a browser on the production build: register
  offline through the real forms, entry encrypted, reload offline and unlock, wrong
  password refused, automatic sync on reconnection, Kinshasa ID, certificate downloaded
  from the Synchronisation page. Passed three runs in a row.
- Unchanged: admin 39, Statistics 25 (on clean data), migration verify 55/55.

Run the browser test with the production build: `npm run build` then
`npx vite preview --port 4173` in `births/frontend`, with the login service and Births API
running.

## Confirming maids' drafts

Doctors and nurses open **Brouillons à confirmer** from the dashboard (with the number
waiting). Each draft shows the child, parents, birth details, who registered it and when,
the clinical and vaccine data, and any duplicate-parent flag from the sync. They can:

- **Confirm**: issues the system ID (clinic's province) and the certificate, which can be
  downloaded at once; recorded as `DRAFT_CONFIRMED` in the audit log.
- **Reject** with a reason (at least 5 characters): the birth becomes `CANCELLED` with the
  reason; recorded as `DRAFT_REJECTED`.

Only drafts of their own clinic are listed; another clinic gets 404, a maid 403, and a
draft already handled 409. API: `GET /api/births/drafts`, `POST /api/births/:id/draft/confirm`,
`POST /api/births/:id/draft/reject`. Tests: `tests/e2e/drafts_confirm.py` (17/17) and
`tests/e2e/drafts_ui.mjs` (10/10 in a browser).

## Reviewing possible duplicate parents

Each flag raised at sync is stored in `family.parent_review_flags` (migration `0005`) and
reviewed by a doctor or nurse of the clinic where it was raised, on **Doublons possibles**
(dashboard entry with the count). The page compares the two records side by side, with
differences highlighted and each record's children listed.

| Flag | Decision | Effect |
| --- | --- | --- |
| Possible duplicate (same name and birth date) | Même personne — fusionner | Children move to the existing record, which gains the fields it lacked; the new record is deleted. Not offered when the two national IDs differ. |
| | Personnes différentes | Flag closed, both records kept |
| Linked by national ID | Lien correct | Flag closed |
| | Lien erroné — séparer | A new record is created from what was typed (without that ID, or with a corrected one) and the child moves to it |

The review is in Births, not the Administration app: the Administration service
deliberately cannot read parents' personal data, and only Births writes family records.
Every decision is audited (`PARENT_REVIEW_*`). API: `GET /api/parents/reviews`,
`POST /api/parents/reviews/:id/resolve` with `action` = `merge` | `different` | `confirm` |
`undo` (and `nin` for undo). Tests: `tests/e2e/parent_review.py` (19/19),
`tests/e2e/parent_review_ui.mjs` (9/9). Flags raised before migration `0005` (test data)
were not back-filled.

## Known gaps

- The old `POST /api/births/draft` and `/:id/confirm` endpoints remain for compatibility;
  the UI no longer uses them.
- Offline, the app cannot search parents registered elsewhere.
