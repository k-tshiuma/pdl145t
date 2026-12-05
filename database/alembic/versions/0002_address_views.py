"""Read views for communes/sectors and villages/quarters (parent address pickers).

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-05
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE VIEW clinics.v_communes_sectors AS
        SELECT id, name, type, area_id FROM clinics.communes_sectors;

        CREATE VIEW clinics.v_villages_quarters AS
        SELECT id, name, commune_sector_id FROM clinics.villages_quarters;

        GRANT SELECT ON clinics.v_communes_sectors, clinics.v_villages_quarters
            TO bcs_admin_svc, bcs_births_svc, bcs_stats_svc;
    """)


def downgrade():
    op.execute("DROP VIEW clinics.v_villages_quarters, clinics.v_communes_sectors;")
