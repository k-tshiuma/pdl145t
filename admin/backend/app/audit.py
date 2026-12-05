import json

from sqlalchemy import text

_INSERT = text("""
    INSERT INTO audit.events (service, actor_type, actor_id, actor_username, action, entity_type,
                              entity_id, clinic_id, result, error_message, ip_address, user_agent,
                              old_values, new_values)
    VALUES ('admin', :actor_type, :actor_id, :actor_username, :action, :entity_type,
            :entity_id, :clinic_id, :result, :error_message, :ip_address, :user_agent,
            CAST(:old_values AS jsonb), CAST(:new_values AS jsonb))
""")


def record(conn, action, *, account=None, username=None, result="SUCCESS", error=None,
           entity_type=None, entity_id=None, ip=None, user_agent=None, details=None, old=None):
    """Append one event to audit.events using the caller's connection and transaction."""
    conn.execute(_INSERT, {
        "actor_type": account.type if account else "ANONYMOUS",
        "actor_id": account.id if account else None,
        "actor_username": account.username if account else username,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "clinic_id": account.clinic_id if account else None,
        "result": result,
        "error_message": error,
        "ip_address": ip,
        "user_agent": user_agent,
        "old_values": json.dumps(_clean(old), default=str) if old else None,
        "new_values": json.dumps(_clean(details), default=str) if details else None,
    })


_SECRET_FIELDS = {"password_hash", "password", "one_time_password", "token_hash"}


def _clean(values):
    """Drop credentials before anything reaches the audit log."""
    return {k: v for k, v in dict(values).items() if k not in _SECRET_FIELDS}
