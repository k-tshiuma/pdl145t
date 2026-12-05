"""One-time passwords for new or reset accounts, and the password policy."""
import secrets

from .errors import invalid

# No easily confused characters (0/O, 1/l/I), so a password read aloud or copied by hand survives.
_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"

# Small built-in deny list. A full breached-password list is a later improvement.
_COMMON = {
    "password", "password1", "password123", "motdepasse", "azerty123", "azertyuiop",
    "qwerty123", "qwertyuiop", "1234567890", "0123456789", "abcdefghij", "iloveyou12",
    "welcome123", "bienvenue1", "test1234!!", "changeme123", "administrator", "rdcongo2026",
}
MIN_LENGTH = 10


def one_time_password():
    """12 random characters in three groups, e.g. 'Hk7p-Rm4t-Qw2z' (about 70 bits)."""
    raw = "".join(secrets.choice(_ALPHABET) for _ in range(12))
    return "-".join(raw[i:i + 4] for i in range(0, 12, 4))


def check_policy(password, username):
    if len(password) < MIN_LENGTH:
        raise invalid(f"Le mot de passe doit contenir au moins {MIN_LENGTH} caractères")
    if password.lower() in _COMMON or len(set(password)) < 4:
        raise invalid("Ce mot de passe est trop courant ou trop simple")
    if username and username.lower() in password.lower():
        raise invalid("Le mot de passe ne doit pas contenir le nom d'utilisateur")
