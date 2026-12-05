"""Review of possible duplicate parents raised at sync (Phase 7 follow-up).

One row per question for a doctor or nurse of the clinic where it was raised:
  NIN_LINK            a new parent was linked to an existing record with the same
                      national ID number; `entered` keeps what was typed, so the link can
                      be undone if the number was wrong.
  POSSIBLE_DUPLICATE  a new parent matches an existing one by name and birth date.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-06
"""
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE family.parent_review_flags (
            id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            kind          text NOT NULL CHECK (kind IN ('NIN_LINK', 'POSSIBLE_DUPLICATE')),
            role          text NOT NULL CHECK (role IN ('father', 'mother')),
            parent_id     uuid NOT NULL,  -- the parent the child is attached to (not a FK: may be merged away)
            candidate_id  uuid,           -- the existing parent it may duplicate (POSSIBLE_DUPLICATE)
            birth_id      uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
            clinic_id     uuid NOT NULL REFERENCES clinics.clinics (id) ON DELETE RESTRICT,
            entered       jsonb,          -- parent data as typed on the device (NIN_LINK)
            status        text NOT NULL DEFAULT 'OPEN'
                          CHECK (status IN ('OPEN', 'MERGED', 'NOT_DUPLICATE', 'LINK_CONFIRMED', 'LINK_UNDONE', 'OBSOLETE')),
            raised_at     timestamptz NOT NULL DEFAULT now(),
            resolved_by   uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
            resolved_at   timestamptz,
            CHECK ((kind = 'POSSIBLE_DUPLICATE') = (candidate_id IS NOT NULL))
        );
        CREATE INDEX parent_review_flags_open_idx ON family.parent_review_flags (clinic_id) WHERE status = 'OPEN';

        GRANT SELECT, INSERT, UPDATE ON family.parent_review_flags TO bcs_births_svc;
    """)


def downgrade():
    op.execute("DROP TABLE family.parent_review_flags;")
