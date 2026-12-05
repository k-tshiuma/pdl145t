from sqlalchemy import create_engine

from . import config

engine = create_engine(config.DATABASE_URL, pool_pre_ping=True)
