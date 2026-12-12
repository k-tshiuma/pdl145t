"""Test setup only: move the dates of birth of test registrations (the API only accepts births
declared within 24 hours, so older births cannot be created through it).

Usage: database/.venv/Scripts/python tests/e2e/set_birth_dates.py '{"<birth id>": "2025-06-15T10:00", ...}'
Only births of clinics whose name starts with "E2E " are changed.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "database"))
import psycopg  # noqa: E402
import bcs_db  # noqa: E402

dates = json.loads(sys.argv[1])
with psycopg.connect(bcs_db.conninfo()) as conn:
    changed = 0
    for birth_id, when in dates.items():
        changed += conn.execute("""
            UPDATE family.children c SET birth_datetime = %s::timestamp
            FROM family.births b JOIN clinics.clinics cl ON cl.id = b.health_center_id
            WHERE b.id = %s AND c.id = b.child_id AND cl.name LIKE 'E2E %%'""", (when, birth_id)).rowcount
print(changed)
