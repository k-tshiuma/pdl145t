"""OCHA COD-AB p-codes on territories and cities (decision 0003).

The p-code links an area to its outline in the territory map
(statistics/frontend/public/rdc_territories.geojson). Values are loaded by
database/etl/build_territory_map.py (and by migrate_sqlite.py on a fresh load).

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-05
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        ALTER TABLE clinics.areas ADD COLUMN pcode text UNIQUE
            CHECK (pcode ~ '^CD[0-9]{4}$');
        COMMENT ON COLUMN clinics.areas.pcode IS
            'OCHA COD-AB v02 admin-2 p-code (GRID3 / Ministry of Health); NULL when OCHA has no separate unit';

        -- New column appended, so dependent views (v_clinics) keep working.
        CREATE OR REPLACE VIEW clinics.v_geo AS
        SELECT a.id AS area_id, a.name AS area_name, a.kind AS area_kind,
               p.id AS province_id, p.name AS province_name, p.code AS province_code,
               a.pcode AS area_pcode
        FROM clinics.areas a JOIN clinics.provinces p ON p.id = a.province_id;
    """)


def downgrade():
    op.execute("""
        DROP VIEW clinics.v_clinics;
        DROP VIEW clinics.v_geo;
        CREATE VIEW clinics.v_geo AS
        SELECT a.id AS area_id, a.name AS area_name, a.kind AS area_kind,
               p.id AS province_id, p.name AS province_name, p.code AS province_code
        FROM clinics.areas a JOIN clinics.provinces p ON p.id = a.province_id;
        CREATE VIEW clinics.v_clinics AS
        SELECT c.id, c.name, c.code, c.status, c.address, c.phone, c.email,
               g.area_id, g.area_name, g.area_kind, g.province_id, g.province_name
        FROM clinics.clinics c JOIN clinics.v_geo g ON g.area_id = c.area_id;
        GRANT SELECT ON clinics.v_geo, clinics.v_clinics TO bcs_admin_svc, bcs_births_svc, bcs_stats_svc;
        ALTER TABLE clinics.areas DROP COLUMN pcode;
    """)
