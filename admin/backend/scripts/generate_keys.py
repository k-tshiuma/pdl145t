"""Generate the RS256 key pair used to sign (Administration) and verify (all services) tokens.

Writes deploy/keys/jwt_private.pem and deploy/keys/jwt_public.pem (git-ignored).
Refuses to overwrite existing keys unless --force is given: replacing the key pair
invalidates every token already issued.
"""
import argparse
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

KEY_DIR = Path(__file__).resolve().parents[3] / "deploy" / "keys"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--force", action="store_true", help="replace existing keys")
    args = ap.parse_args()

    private_path, public_path = KEY_DIR / "jwt_private.pem", KEY_DIR / "jwt_public.pem"
    if private_path.exists() and not args.force:
        raise SystemExit(f"{private_path} already exists; use --force to replace it")

    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    KEY_DIR.mkdir(parents=True, exist_ok=True)
    private_path.write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    public_path.write_bytes(key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
    print(f"wrote {private_path} and {public_path}")


if __name__ == "__main__":
    main()
