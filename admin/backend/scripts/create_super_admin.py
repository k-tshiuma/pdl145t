"""Create the first super administrator of a new installation.

Prints a one-time password; the account must choose its own password at first sign-in.
Refuses to run once any super administrator exists: further accounts are created in the
Administration app, where they are audited against the person who created them.

Usage (from admin/backend):
  .venv/bin/python scripts/create_super_admin.py --username jkabila --first-name Jean --last-name Kabila [--email ...]
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import text  # noqa: E402

from app import audit, passwords, security  # noqa: E402
from app.db import engine  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--username", required=True)
    ap.add_argument("--first-name", required=True)
    ap.add_argument("--last-name", required=True)
    ap.add_argument("--email")
    args = ap.parse_args()

    one_time = passwords.one_time_password()
    with engine.begin() as conn:
        if conn.execute(text("SELECT 1 FROM admin.admins WHERE role = 'SUPER_ADMIN' LIMIT 1")).first():
            sys.exit("a super administrator already exists; create other accounts in the Administration app")
        admin_id = conn.execute(text("""
            INSERT INTO admin.admins (username, first_name, last_name, email, password_hash, role, must_change_password)
            VALUES (:u, :f, :l, :e, :h, 'SUPER_ADMIN', true) RETURNING id
        """), {"u": args.username, "f": args.first_name, "l": args.last_name, "e": args.email,
               "h": security.password_hasher.hash(one_time)}).scalar_one()
        audit.record(conn, "ADMIN_CREATED", username="install-script", entity_type="admin", entity_id=str(admin_id),
                     details={"username": args.username, "role": "SUPER_ADMIN", "via": "create_super_admin.py"})
    print(f"super administrator '{args.username}' created")
    print(f"one-time password: {one_time}")
    print("Give it to the person in private; they must choose their own password at first sign-in.")


if __name__ == "__main__":
    main()
