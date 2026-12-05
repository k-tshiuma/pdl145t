"""Transactions for the admin API, with database errors turned into API errors."""
from contextlib import contextmanager

import psycopg.errors as pg
from sqlalchemy.exc import DBAPIError

from .db import engine
from .errors import ApiError, conflict, invalid

# Messages raised by the integrity triggers in database/alembic/versions/0001_baseline.py.
_TRIGGER_MESSAGES = {
    "at least one active SUPER_ADMIN must remain": "Au moins un super administrateur actif doit rester",
    "is already used by": "Ce nom d'utilisateur est déjà utilisé",
    "CIVIL_REGISTRAR is assigned to a territory or city": "Un officier d'état civil est affecté à un territoire ou une ville, pas à un centre",
    "is assigned to a clinic": "Ce membre du personnel doit être affecté à un centre de santé",
}

_UNIQUE_MESSAGES = {
    "username": "Ce nom d'utilisateur est déjà utilisé",
    "email": "Cette adresse e-mail est déjà utilisée",
    "national_id": "Ce numéro national d'identité est déjà enregistré",
    "service_number": "Ce numéro de service est déjà enregistré",
    "code": "Ce code de centre est déjà utilisé",
}


def translate(e: DBAPIError) -> ApiError:
    orig = e.orig
    if isinstance(orig, pg.ForeignKeyViolation):
        return conflict("Impossible : cet élément est encore utilisé ailleurs. Désactivez-le plutôt.")
    if isinstance(orig, pg.UniqueViolation):
        name = (orig.diag.constraint_name or "")
        for key, message in _UNIQUE_MESSAGES.items():
            if key in name:
                return conflict(message)
        return conflict("Cet élément existe déjà")
    if isinstance(orig, pg.RaiseException):
        text = orig.diag.message_primary or ""
        for key, message in _TRIGGER_MESSAGES.items():
            if key in text:
                return conflict(message)
        return conflict(text)
    if isinstance(orig, (pg.CheckViolation, pg.NotNullViolation, pg.InvalidTextRepresentation)):
        return invalid("Valeur invalide")
    raise e


@contextmanager
def transaction():
    """One transaction per request; commits on success, rolls back on any error.

    Deferred constraints (e.g. the active super admin rule) fire at commit, which is
    inside this try, so they are translated too.
    """
    try:
        with engine.begin() as conn:
            yield conn
    except DBAPIError as e:
        raise translate(e) from e
