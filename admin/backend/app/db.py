from sqlalchemy import create_engine

from . import config

# Connects as bcs_admin: read/write on admin, personnel, clinics; insert on audit.events.
engine = create_engine(config.DATABASE_URL, pool_pre_ping=True)
