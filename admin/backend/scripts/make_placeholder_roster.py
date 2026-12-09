"""Write a roster CSV of placeholder clinics and staff for every territory (not for cities).

Each territory gets 5 clinics named "<territory> <n>"; each clinic 1 doctor, 2 nurses, 2 maids,
and 1 civil registrar who is attached to the territory itself (decision: a registrar is never
assigned to a clinic). The people are invented, with national IDs and service numbers prefixed
"PH-" so they are easy to find and replace when the real roster arrives. The same seed gives
the same people.

The output has the format load_roster.py reads; the real roster uses the same columns.

Usage (from admin/backend):
  .venv/Scripts/python scripts/make_placeholder_roster.py --out ../../.run-logs/roster-placeholder.csv
"""
import argparse
import csv
import random
import re
import sys
import unicodedata
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import text  # noqa: E402

from app.db import engine  # noqa: E402

CLINICS_PER_TERRITORY = 5
# category, username prefix, how many per clinic
SLOTS = [("DOCTOR", "med", 1), ("NURSE", "inf", 2), ("MAID", "aide", 2), ("CIVIL_REGISTRAR", "oec", 1)]
COLUMNS = ["territory_id", "territory", "clinic_number", "clinic_name", "clinic_code", "category",
           "first_name", "last_name", "post_name", "national_id", "service_number", "username", "phone",
           "employment_start_date"]

FIRST_NAMES = [
    "Jean", "Pierre", "Joseph", "Patrick", "Christian", "Didier", "Fabrice", "Jacques", "Olivier", "Serge",
    "Emmanuel", "Trésor", "Junior", "Héritier", "Guy", "Albert", "Paul", "Moïse", "Faustin", "Dieudonné",
    "Marie", "Jeanne", "Chantal", "Bernadette", "Esther", "Grâce", "Nathalie", "Sarah", "Josée", "Rachel",
    "Christine", "Mireille", "Solange", "Pascaline", "Ruth", "Béatrice", "Annie", "Déborah", "Clarisse", "Gisèle",
]
LAST_NAMES = [
    "Kabongo", "Mukendi", "Tshibangu", "Kalala", "Ilunga", "Mbuyi", "Kasongo", "Ngoy", "Mwamba", "Lukusa",
    "Mutombo", "Kazadi", "Banza", "Kanku", "Mbala", "Nzuzi", "Lusamba", "Makiese", "Mavungu", "Nsimba",
    "Bokungu", "Bolamba", "Lokuli", "Ekofo", "Mbombo", "Ngandu", "Kayembe", "Tshilombo", "Kapinga", "Musau",
    "Kahindo", "Kambale", "Masika", "Paluku", "Mumbere", "Kavira", "Bahati", "Lumumba", "Amisi", "Bisimwa",
]
POST_NAMES = [
    "Mbayo", "Kitenge", "Ngalula", "Mulumba", "Kabeya", "Kanyinda", "Tshiala", "Mujinga", "Mpoyi", "Kalonji",
    "Lokwa", "Bompeti", "Ekila", "Makengo", "Wembi", "Lisasi", "Mabiala", "Ndombe", "Kiala", "Matondo",
]


def slug(name):
    """'Seke-Banza' -> 'sekebanza' (ASCII, no separators), for usernames."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", ascii_name.lower())


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True, help="CSV file to write")
    ap.add_argument("--seed", type=int, default=145)
    args = ap.parse_args()

    with engine.connect() as conn:
        territories = conn.execute(text(
            "SELECT id, name, pcode FROM clinics.areas WHERE kind = 'TERRITORY' ORDER BY pcode, name")).all()
    if not territories:
        sys.exit("no territories in the database; load the reference geography first")

    rng = random.Random(args.seed)
    seq = 0
    rows = []
    for t in territories:
        for n in range(1, CLINICS_PER_TERRITORY + 1):
            clinic = {"territory_id": t.id, "territory": t.name, "clinic_number": n,
                      "clinic_name": f"{t.name} {n}", "clinic_code": f"{t.pcode or t.id}-{n}"}
            for category, prefix, count in SLOTS:
                for i in range(1, count + 1):
                    seq += 1
                    numbered = f"{prefix}{i}" if count > 1 else prefix
                    rows.append({
                        **clinic,
                        "category": category,
                        "first_name": rng.choice(FIRST_NAMES),
                        "last_name": rng.choice(LAST_NAMES),
                        "post_name": rng.choice(POST_NAMES),
                        "national_id": f"PH-NID-{seq:06d}",
                        "service_number": f"PH-SRV-{seq:06d}",
                        "username": f"{numbered}.{slug(t.name)}{n}",
                        "phone": f"+243 81 {rng.randint(0, 999):03d} {rng.randint(0, 9999):04d}",
                        "employment_start_date": (date(2020, 1, 1) + timedelta(days=rng.randint(0, 2000))).isoformat(),
                    })

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(territories)} territories, {len(territories) * CLINICS_PER_TERRITORY} clinics, "
          f"{len(rows)} staff -> {out}")


if __name__ == "__main__":
    main()
