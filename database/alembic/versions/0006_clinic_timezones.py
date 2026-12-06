"""Time zone per province and per clinic.

The DRC has two time zones (IANA): Africa/Kinshasa (UTC+1) for the former provinces of
Kinshasa, Bas-Congo, Bandundu and Équateur, and Africa/Lubumbashi (UTC+2) for the rest.
Each province records its zone; each clinic has its own, taken from its province unless
set otherwise (a clinic near a boundary may follow the other zone). Certificates print
registration and issue dates in the clinic's zone.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-06
"""
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

# Province codes on UTC+1; every other province is on UTC+2.
WEST = ("KIN", "KOC", "KWA", "KWI", "MAI", "EQU", "MON", "NUB", "SUB", "TSU")
ZONES = "('Africa/Kinshasa', 'Africa/Lubumbashi')"


def upgrade():
    west = ", ".join(f"'{c}'" for c in WEST)
    op.execute(f"""
        ALTER TABLE clinics.provinces ADD COLUMN timezone text CHECK (timezone IN {ZONES});
        UPDATE clinics.provinces
           SET timezone = CASE WHEN code IN ({west}) THEN 'Africa/Kinshasa' ELSE 'Africa/Lubumbashi' END;
        ALTER TABLE clinics.provinces ALTER COLUMN timezone SET NOT NULL;

        ALTER TABLE clinics.clinics ADD COLUMN timezone text CHECK (timezone IN {ZONES});
        UPDATE clinics.clinics c SET timezone = p.timezone
          FROM clinics.areas a JOIN clinics.provinces p ON p.id = a.province_id
         WHERE a.id = c.area_id;
        ALTER TABLE clinics.clinics ALTER COLUMN timezone SET NOT NULL;

        -- A clinic created without a zone (Administration app, data migration) gets its province's.
        CREATE FUNCTION clinics.clinic_default_timezone() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.timezone IS NULL THEN
                SELECT p.timezone INTO NEW.timezone
                  FROM clinics.areas a JOIN clinics.provinces p ON p.id = a.province_id
                 WHERE a.id = NEW.area_id;
            END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER clinic_default_timezone BEFORE INSERT OR UPDATE ON clinics.clinics
            FOR EACH ROW EXECUTE FUNCTION clinics.clinic_default_timezone();

        -- New column appended, so the views and grants built on v_clinics keep working.
        CREATE OR REPLACE VIEW clinics.v_clinics AS
        SELECT c.id, c.name, c.code, c.status, c.address, c.phone, c.email,
               g.area_id, g.area_name, g.area_kind, g.province_id, g.province_name, c.timezone
        FROM clinics.clinics c JOIN clinics.v_geo g ON g.area_id = c.area_id;
    """)


def downgrade():
    # A view cannot lose a column in place: drop it, recreate it and restore its grants.
    op.execute("""
        DROP VIEW clinics.v_clinics;
        CREATE VIEW clinics.v_clinics AS
        SELECT c.id, c.name, c.code, c.status, c.address, c.phone, c.email,
               g.area_id, g.area_name, g.area_kind, g.province_id, g.province_name
        FROM clinics.clinics c JOIN clinics.v_geo g ON g.area_id = c.area_id;
        GRANT SELECT ON clinics.v_clinics TO bcs_admin_svc, bcs_births_svc, bcs_stats_svc;
        DROP TRIGGER clinic_default_timezone ON clinics.clinics;
        DROP FUNCTION clinics.clinic_default_timezone();
        ALTER TABLE clinics.clinics DROP COLUMN timezone;
        ALTER TABLE clinics.provinces DROP COLUMN timezone;
    """)
