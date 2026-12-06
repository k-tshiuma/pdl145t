"""Who refused a certificate, and when (civil registrar's legal validation).

A refused certificate goes back to the clinic, which shows the registrar's name and the date
next to the reason. The Births service may only append to the audit log, not read it, so
the refusal is recorded on the certificate; it is cleared when the clinic resubmits the
corrected act (the history stays in `notes` and in the audit log).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-06
"""
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        ALTER TABLE family.birth_certificates
            ADD COLUMN refused_by uuid REFERENCES personnel.staff(id) ON DELETE RESTRICT,
            ADD COLUMN refused_at timestamptz;
    """)


def downgrade():
    op.execute("ALTER TABLE family.birth_certificates DROP COLUMN refused_at, DROP COLUMN refused_by;")
