"""Create a self-signed TLS certificate for local HTTPS testing of the reverse proxy.

Covers births/stats/admin.bcs.localhost (browsers resolve *.localhost to this machine).
Writes deploy/proxy/certs/ (git-ignored). Production uses a real certificate instead.

Run: admin/backend/.venv/Scripts/python deploy/proxy/make_dev_cert.py
"""
import datetime
import ipaddress
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

CERT_DIR = Path(__file__).resolve().parent / "certs"
NAMES = ["births.bcs.localhost", "stats.bcs.localhost", "admin.bcs.localhost", "bcs.localhost"]


def main():
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "BCS local development")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject).issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(
            [x509.DNSName(n) for n in NAMES] + [x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    CERT_DIR.mkdir(exist_ok=True)
    (CERT_DIR / "bcs-dev.key").write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    (CERT_DIR / "bcs-dev.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    print(f"wrote {CERT_DIR / 'bcs-dev.crt'} for {', '.join(NAMES)} (valid 1 year)")


if __name__ == "__main__":
    main()
