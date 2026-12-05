# BCS database

One PostgreSQL 16 database with five schemas. The migration history lives in
`alembic/versions/` and is the single source of truth for the schema; the Knex
migrations in `births/backend` are frozen at `011`.

| Schema | Owner service | Holds |
| --- | --- | --- |
| `admin` | Administration | Super admins, admins, auditors, refresh tokens |
| `personnel` | Administration | Doctors, nurses, maids, civil registrars, clinic/area assignments |
| `clinics` | Administration | Provinces → areas (territories and cities) → clinics |
| `family` | Births | Parents, children, births, exams, vaccines, care, certificates |
| `audit` | shared, append-only | Hash-chained events from every service |

Each service connects as its own login role (`bcs_admin`, `bcs_births`, `bcs_stats`) and
can only reach what the access matrix in the plan allows; `etl/verify.py` tests this.

## Set up a development database

From the repository root:

```sh
cp deploy/.env.example deploy/.env          # then put real passwords in deploy/.env
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d

python -m venv database/.venv
database/.venv/Scripts/python -m pip install -r database/requirements.txt   # bin/ on Linux/macOS

cd database
.venv/Scripts/alembic upgrade head
.venv/Scripts/python bootstrap_roles.py
```

## Migrate the SQLite data

```sh
database/.venv/Scripts/python database/etl/transform_geo.py      # rebuild reference CSVs
database/.venv/Scripts/python database/etl/migrate_sqlite.py --reset
database/.venv/Scripts/python database/etl/verify.py --test-password 'Test1234!'
```

- `migrate_sqlite.py` reads a temporary **copy** of `births/backend/data/pdl145t.db`, loads
  everything in one transaction, and checks the source checksum is unchanged.
- `--reset` drops and recreates all five schemas: use it only for test runs.
- `verify.py` writes a report to `etl/reports/` and exits non-zero if any check fails.
  `--test-password` is for test data only.

## Backups, restore checks and health

See `docs/phase6-operations.md` (`database/ops/backup.py`, `restore_check.py`,
`healthcheck.py`).

## Rollback

Nothing in this folder modifies the SQLite database, so the running Births app is
unaffected. To remove the PostgreSQL side entirely:

```sh
cd database && .venv/Scripts/alembic downgrade base
docker compose -f ../deploy/docker-compose.yml --env-file ../deploy/.env down -v   # -v deletes the data volume
```
