"""Offline registration (Phase 7): sync receipts and the device's recording time.

family.sync_receipts makes POST /api/births/sync idempotent: the device's id for a
registration is recorded with the result, so a registration sent twice (lost reply,
retry after a timeout) is processed once and the second call gets the same answer.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-06
"""
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE family.sync_receipts (
            client_id    uuid PRIMARY KEY,
            kind         text NOT NULL CHECK (kind IN ('birth')),
            staff_id     uuid NOT NULL REFERENCES personnel.staff (id) ON DELETE RESTRICT,
            clinic_id    uuid NOT NULL REFERENCES clinics.clinics (id) ON DELETE RESTRICT,
            recorded_at  timestamptz NOT NULL,
            received_at  timestamptz NOT NULL DEFAULT now(),
            offline      boolean NOT NULL,
            result       jsonb NOT NULL
        );
        CREATE INDEX sync_receipts_staff_idx ON family.sync_receipts (staff_id, received_at);

        -- When the registration was made on the device (may be earlier than created_at,
        -- which is when the server received it).
        ALTER TABLE family.births ADD COLUMN recorded_at timestamptz;

        GRANT SELECT, INSERT ON family.sync_receipts TO bcs_births_svc;
    """)


def downgrade():
    op.execute("""
        ALTER TABLE family.births DROP COLUMN recorded_at;
        DROP TABLE family.sync_receipts;
    """)
