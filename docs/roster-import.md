# Clinics and staff roster

PDL-145T covers the 145 territories. Each territory has 5 clinics named
"<territory> 1" to "<territory> 5". Cities get clinics only where hospitals are listed in
`database/etl/reference/city_hospitals.csv` (so far the 5 general hospitals of Mbuji-Mayi); they
keep their own names. Each clinic has 1 doctor, 2 nurses, 2 maids (aides-soignant·es)
and 1 civil registrar. The registrar is attached to the territory, not to the clinic: the
database allows a civil registrar only on a territory or city (decision 0001), so a territory
has 5 registrars. That makes 725 clinics and 4,350 accounts.

## Roster file

One CSV row per person (UTF-8). Clinic columns are repeated on each of its 6 rows.

| Column | Example | Notes |
| --- | --- | --- |
| territory_id | `kc07g8` | `clinics.areas.id` of a territory or city |
| territory | `Moanda` | for reading only |
| clinic_number | `1` | 1 to 5 |
| clinic_name | `Moanda 1` | must be "<territory> <number>" in a territory; free in a city |
| clinic_code | `CD2003-1` | territory P-code + number; how a clinic is matched on reload |
| category | `NURSE` | `DOCTOR`, `NURSE`, `MAID` or `CIVIL_REGISTRAR` |
| first_name, last_name, post_name | | post_name optional |
| national_id, service_number | | unique |
| username | `inf1.moanda1` | how a person is matched on reload |
| phone, employment_start_date | `+243 81 451 0400`, `2023-09-21` | optional; date as YYYY-MM-DD |
| commune | `Kanshi` | optional; a commune or secteur of the area (address tables) |

Usernames: `med.` doctor, `inf1.`/`inf2.` nurses, `aide1.`/`aide2.` maids, `oec.` registrar,
then the territory name without accents, spaces or hyphens and the clinic number. City hospital
staff use the hospital's short name instead (`inf1.dipumba`).

## Commands

From `admin/backend` (on a Linux server: `sudo -u bcs .venv/bin/python ...` in `/opt/bcs/admin/backend`):

```bash
# Placeholder people (national IDs and service numbers start with "PH-"); same seed, same people.
# Includes the city hospitals; their communes must be loaded first (database/etl/load_city_quarters.py --yes)
.venv/Scripts/python scripts/make_placeholder_roster.py --out ../../.run-logs/roster-placeholder.csv

# Check a file without writing (lists every problem)
.venv/Scripts/python scripts/load_roster.py ROSTER.csv --check

# Load: one-time passwords of the new accounts go to a new file, the only copy
.venv/Scripts/python scripts/load_roster.py ROSTER.csv --credentials ../../../_credentials/NAME.csv

# Development database only: same password for every new account, no forced change
.venv/Scripts/python scripts/load_roster.py ROSTER.csv --test-password 'Test1234!'
```

The load is all or nothing and can be run again: clinics are matched by code and people by
username. Changed profile fields are updated, changed clinics reassigned, and new people
created. Nobody is deleted: deactivate leavers in the Administration app. Every change is in
the audit log under `roster-import`. Hashing passwords takes about 4 minutes for 4,350 accounts.

Keep credentials files outside the repository (e.g. `C:\xampp\htdocs\BCS\_credentials`). Hand
the passwords out securely, then delete the file.

## Clearing test data first

```bash
database/.venv/Scripts/python database/ops/backup.py
database/.venv/Scripts/python database/etl/wipe_operational_data.py         # shows the counts
database/.venv/Scripts/python database/etl/wipe_operational_data.py --yes   # deletes
```

This deletes every clinic, staff account and family record (births, parents, certificates).
Geography, administrators and the audit log stay. On a Linux server, run the backup with
`systemctl start bcs-job@backup.service` and the wipe from `/opt/bcs` with `database/.venv/bin/python`.

## Replacing placeholders with the real roster

The real roster uses the same usernames and clinic codes, so loading it over the placeholders
updates names and identifiers in place. Existing accounts keep their passwords. To give the
real people fresh one-time passwords instead, wipe first and load the real file.
