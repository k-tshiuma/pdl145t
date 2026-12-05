"""Build the territory map from OCHA's COD-AB boundaries (decision 0003).

Source: OCHA, Democratic Republic of the Congo - Subnational Administrative Boundaries
(COD-AB v02, valid from 2026-11-26), https://data.humdata.org/dataset/cod-ab-cod,
licence CC BY-IGO. Only the admin-2 layer ("Territoire-Ville") is read: from a local
file if given, otherwise straight out of the remote ZIP with range requests (~35 MB of
the 589 MB archive).

Writes:
  database/etl/reference/area_pcodes.csv              our area id -> OCHA p-code
  statistics/frontend/public/rdc_territories.geojson   simplified territory outlines
  statistics/frontend/public/rdc_provinces_outline.geojson  province outlines (dissolved)
With --apply, also stores the p-codes in clinics.areas (needs migration 0003).

Usage (from the repository root):
  database/.venv/Scripts/python database/etl/build_territory_map.py [--source cod_admin2.geojson] [--apply]
"""
import argparse
import csv
import json
import re
import sys
import unicodedata
from datetime import date
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

ETL = Path(__file__).resolve().parent
ROOT = ETL.parents[1]
REF = ETL / "reference"
PUBLIC = ROOT / "statistics" / "frontend" / "public"
REMOTE = ("https://data.humdata.org/dataset/f42132b9-8cc6-4201-b020-9259c56e8868/resource/"
          "8a56d9f8-36ce-4f65-8320-1b066c38b2f5/download/cod_admin_boundaries.geojson.zip")
ATTRIBUTION = {
    "source": "OCHA — Democratic Republic of the Congo, Subnational Administrative Boundaries (COD-AB)",
    "url": "https://data.humdata.org/dataset/cod-ab-cod",
    "licence": "CC BY-IGO",
    "processing": "Admin-2 layer only; geometry simplified for web display by BCS (build_territory_map.py).",
}
# OCHA names that differ from ours: (OCHA name, province) -> our name.
# In COD-AB v02 the Beni territory is named after its seat, Oïcha; "Beni" is the city.
ALIASES = {("oicha", "nordkivu"): "beni"}
TOLERANCE = 0.01  # degrees (~1 km): enough detail at country/province zoom, small file
DIGITS = 4


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", s)


def read_csv(name):
    with open(REF / name, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def load_source(path):
    if path:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    sys.path.insert(0, str(ETL))
    from remote_zip import open_remote_zip
    z, _ = open_remote_zip(REMOTE)
    with z.open("cod_admin2.geojson") as f:
        return json.load(f)


def round_coords(geom):
    def r(c):
        return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], DIGITS), round(c[1], DIGITS)]
    out = mapping(geom)
    return {"type": out["type"], "coordinates": r(out["coordinates"])}


def match(features):
    """Pairs each OCHA unit with our territory or city of the same name in the same province.

    When a territory and a city share a name, OCHA has a single unit; it goes to the
    one whose kind matches the unit's type (territory by default).
    """
    provinces = {p["id"]: p["name"] for p in read_csv("provinces.csv")}
    ours = {}
    for t in read_csv("territories.csv"):
        kind = "CITY" if t["id"] == "ks01c1" else "TERRITORY"
        ours.setdefault((norm(t["name"]), norm(provinces[t["province_id"]])), []).append((t["id"], kind))
    for c in read_csv("cities.csv"):
        ours.setdefault((norm(c["name"]), norm(c["province_name"])), []).append((c["id"], "CITY"))

    pairs, unmatched = [], []
    for f in features:
        p = f["properties"]
        name, province = norm(p["adm2_name"]), norm(p["adm1_name"])
        candidates = ours.get((ALIASES.get((name, province), name), province), [])
        if not candidates:
            unmatched.append(p)
            continue
        is_city = "ville" in norm(p.get("adm2_type")) or "city" in norm(p.get("adm2_type"))
        wanted = "CITY" if is_city else "TERRITORY"
        chosen = next((c for c in candidates if c[1] == wanted), candidates[0])
        pairs.append((chosen[0], f))
    return pairs, unmatched


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source", help="local cod_admin2.geojson (default: read from the remote archive)")
    ap.add_argument("--apply", action="store_true", help="store the p-codes in clinics.areas")
    args = ap.parse_args()

    data = load_source(args.source)
    features = data["features"]
    pairs, unmatched = match(features)
    errors = []

    # Every one of our territories must have an outline.
    territory_ids = {t["id"] for t in read_csv("territories.csv")}
    missing = territory_ids - {area_id for area_id, _ in pairs}
    if missing:
        errors.append(f"territories without an OCHA unit: {sorted(missing)}")

    with open(REF / "area_pcodes.csv", "w", newline="", encoding="utf-8") as out:
        w = csv.writer(out)
        w.writerow(["area_id", "pcode", "cod_name", "cod_province", "cod_type"])
        for area_id, f in sorted(pairs, key=lambda x: x[1]["properties"]["adm2_pcode"]):
            p = f["properties"]
            w.writerow([area_id, p["adm2_pcode"], p["adm2_name"], p["adm1_name"], p.get("adm2_type")])

    area_of = {f["properties"]["adm2_pcode"]: area_id for area_id, f in pairs}
    version = features[0]["properties"].get("version")
    valid_on = str(features[0]["properties"].get("valid_on") or "")[:10]
    meta = {**ATTRIBUTION, "version": version, "valid_on": valid_on, "built_on": date.today().isoformat()}

    territories, by_province = [], {}
    for f in features:
        p = f["properties"]
        geom = shape(f["geometry"])
        by_province.setdefault((p["adm1_pcode"], p["adm1_name"]), []).append(geom)
        simple = geom.simplify(TOLERANCE, preserve_topology=True)
        territories.append({"type": "Feature", "geometry": round_coords(simple), "properties": {
            "pcode": p["adm2_pcode"], "name": p["adm2_name"], "type": p.get("adm2_type"),
            "province": p["adm1_name"], "area_id": area_of.get(p["adm2_pcode"]),
        }})
    provinces = [{"type": "Feature", "properties": {"pcode": code, "name": name},
                  "geometry": round_coords(unary_union(geoms).simplify(TOLERANCE, preserve_topology=True))}
                 for (code, name), geoms in sorted(by_province.items())]

    PUBLIC.mkdir(parents=True, exist_ok=True)
    for name, feats in (("rdc_territories.geojson", territories), ("rdc_provinces_outline.geojson", provinces)):
        path = PUBLIC / name
        path.write_text(json.dumps({"type": "FeatureCollection", "metadata": meta, "features": feats},
                                   ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{name}: {len(feats)} features, {path.stat().st_size / 1e6:.2f} MB")

    print(f"OCHA units: {len(features)}  matched: {len(pairs)}  unmatched: "
          f"{[(u['adm2_name'], u['adm1_name']) for u in unmatched]}")

    if args.apply and not errors:
        sys.path.insert(0, str(ROOT / "database"))
        import bcs_db
        import psycopg
        with psycopg.connect(bcs_db.conninfo()) as conn:
            conn.execute("UPDATE clinics.areas SET pcode = NULL")
            for area_id, f in pairs:
                conn.execute("UPDATE clinics.areas SET pcode = %s WHERE id = %s", (f["properties"]["adm2_pcode"], area_id))
            n = conn.execute("SELECT count(*) FROM clinics.areas WHERE pcode IS NOT NULL").fetchone()[0]
        print(f"stored {n} p-codes in clinics.areas")

    for e in errors:
        print("FAIL:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
