"""Create or update the login role each service connects with.

Run after `alembic upgrade head`. Passwords come from deploy/.env; rerunning the
script rotates them to whatever deploy/.env now holds.
"""
import os

import psycopg
from psycopg import sql

import bcs_db


def main():
    with psycopg.connect(bcs_db.conninfo()) as conn:
        for role, (password_var, group, search_path) in bcs_db.SERVICE_ROLES.items():
            password = os.environ.get(password_var)
            if not password:
                raise SystemExit(f"{password_var} is not set in deploy/.env")
            exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,)).fetchone()
            verb = "ALTER" if exists else "CREATE"
            # INHERIT so the login role gets its group's privileges.
            conn.execute(sql.SQL("{} ROLE {} LOGIN INHERIT PASSWORD {}").format(
                sql.SQL(verb), sql.Identifier(role), sql.Literal(password)))
            conn.execute(sql.SQL("GRANT {} TO {}").format(sql.Identifier(group), sql.Identifier(role)))
            conn.execute(sql.SQL("ALTER ROLE {} SET search_path = {}").format(
                sql.Identifier(role), sql.SQL(search_path)))
            print(f"{'created' if verb == 'CREATE' else 'updated'} {role} (member of {group}, search_path {search_path})")


if __name__ == "__main__":
    main()
