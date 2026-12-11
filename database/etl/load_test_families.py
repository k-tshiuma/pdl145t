"""Generate and load test families (parents, children, births, certificates) for one province.

Default: Kasaï-Oriental (KAO), 135 couples + 30 single mothers = 300 parents, 1000 children
aged 0-18, 33 of them with an unknown father. Families are spread at random over the
province's territories that have clinics; each family lives in one territory and its
children are born at that territory's clinics.

Every child gets a VALIDATED birth and a certificate. Certificates the territory's civil
registrar would have had time to handle are LEGALLY_VALIDATED with an act number; those
of the last few weeks stay in PRE_REGISTRATION, waiting in the registrar's queue.
Certificate PDFs are not written: the app generates them on first download.

With --area (a city or territory id, e.g. v-mbuji-mayi), only that area is used and the sizes
are random unless given: over 1000 children, couples and some single mothers. Where the area
has communes and quartiers in the address tables, each family gets one: communes weighted by
reference/city_quarters.csv populations, quartiers at random. Families mostly use the clinic of
their own commune when there is one.

All rows carry local_id 'seed-<province or area>:...', so --remove deletes exactly what was loaded.
Names, birth dates, NINs and phone numbers are invented (fixed random seed, reproducible).

Usage (from the repository root):
  database/.venv/Scripts/python database/etl/load_test_families.py            # preview only
  database/.venv/Scripts/python database/etl/load_test_families.py --yes      # load
  database/.venv/Scripts/python database/etl/load_test_families.py --remove --yes
  database/.venv/Scripts/python database/etl/load_test_families.py --area v-mbuji-mayi --yes
"""
import argparse
import csv
import json
import random
import re
import sys
import unicodedata
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bcs_db  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
QUARTERS = Path(__file__).resolve().parent / "reference" / "city_quarters.csv"

# Luba (Tshiluba) family names common in the Kasaï; the second list is mostly given to women.
NAMES = """KABEYA MUKENDI TSHIBANDA KALALA MBUYI ILUNGA KASONGO MULUMBA TSHIMANGA KANKU KAZADI MUTOMBO
KABONGO TSHILUMBA KALONJI TSHIAMALA MUAMBA MPOYI KABASELE LUKUSA NGOYI BANZA MWAMBA KADIMA KAYEMBE
MULAMBA KALOMBO MBAYA NGANDU MUTEBA KABUYA TSHIKALA MUSUNGAYI MPINDA BADIBANGA KANKONDE LUMBALA
NKASHAMA TSHIBANGU MUKUNA KALAMBAYI MBIYA TSHITENGE KABAMBA KASANDA NGINDU KASHALA MUKADI KANDOLO
BUKASA KALENGA TSHIBUABUA MUSAMPA KATAMBAYI NDAYE TSHIMPANGILA MUKENGESHAYI KAPUKU NSAPU""".split()
NAMES_F = """NGALULA MUJINGA KAPINGA MBOMBO BILONDA NTUMBA KANYINDA TSHIBOLA NGELEKA MBUYAMBA MBELU
KABEDI NSENGA MPEMBA TSHIELA NGONDO KANKOLONGO MUSAU BIAYA MASENGU KAPAJIKA NGOMBA""".split()
FIRST_M = """Jean Pierre Joseph Emmanuel Patrick Daniel Samuel David Jonathan Christian Albert André Paul
Théodore Gédéon Moïse Josué Héritier Glody Exaucé Benjamin Didier Fiston Christophe Jacques François
Michel Olivier Serge Trésor Dieudonné Bienvenu Jérémie Élie Gloire Dorcel Bertin Augustin Célestin
Nathan Isaac Caleb Prince Rodrigue Junior Lévi Josias""".split()
FIRST_F = """Marie Thérèse Joséphine Esther Ruth Sarah Rachel Grâce Divine Merveille Bénédicte Christelle
Nadine Chantal Jeanne Anne Solange Béatrice Pascaline Agnès Odette Rebecca Naomie Dorcas Prisca
Exaucée Fidélie Clarisse Annie Mamie Sylvie Lydie Monique Brigitte Henriette Albertine Gracia Plamedie
Ornella Dorcelle Sephora Débora Rosette Victorine""".split()
JOBS_M = ["Cultivateur", "Commerçant", "Enseignant", "Creuseur de diamant", "Chauffeur", "Maçon",
          "Pasteur", "Agent de l'État", "Mécanicien", "Menuisier", "Infirmier", "Sans emploi"]
JOBS_F = ["Cultivatrice", "Commerçante", "Ménagère", "Enseignante", "Couturière", "Infirmière",
          "Vendeuse", "Étudiante", "Agente de l'État", "Sans emploi"]
UNKNOWN_FATHER = ["Père non déclaré par la mère", "Père inconnu", "Père absent et non identifié",
                  "La mère n'a pas souhaité déclarer le père"]
PHONE_PREFIXES = ["81", "82", "83", "84", "85", "89", "90", "97", "98", "99"]

MIN_GAP = 456             # days between two pregnancies of the same mother (15 months)
TWIN_RATE = 0.03          # per pregnancy
REGISTRAR_DELAY = (3, 60)  # days between the clinic's validation and the civil registrar's


def ascii_lower(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


class Gen:
    def __init__(self, rnd, today, used_nins):
        self.r = rnd
        self.today = today
        self.used_nins = set(used_nins)

    def nin(self):
        while True:
            n = f"{self.r.randrange(100_000_000, 1_000_000_000)}"
            if n not in self.used_nins:
                self.used_nins.add(n)
                return n

    def phone(self):
        return f"+243{self.r.choice(PHONE_PREFIXES)}{self.r.randrange(10**6, 10**7)}"

    def family_name(self, female):
        pool = NAMES + NAMES_F if female and self.r.random() < 0.5 else NAMES
        return self.r.choice(pool)

    def pregnancy_dates(self, k, start):
        """k delivery dates in [start, today], at least MIN_GAP days apart, otherwise random."""
        start = datetime.combine(start, datetime.min.time())
        window = (self.today - start.date()).days
        slack = window - (k - 1) * MIN_GAP
        w = [self.r.random() ** 1.5 for _ in range(k + 1)]
        scale = slack / sum(w)
        d, out = start + timedelta(days=w[0] * scale), []
        for i in range(k):
            out.append(d)
            d += timedelta(days=MIN_GAP + w[i + 1] * scale)
        return [x.date() for x in out]

    def birth_date_for(self, first, last, min_age, max_age, young=17, old=32):
        """A birth date making the person min_age..max_age at both the first and last child."""
        lo = max(last - timedelta(days=365.25 * max_age), first - timedelta(days=365.25 * old))
        hi = min(first - timedelta(days=365.25 * min_age), first - timedelta(days=365.25 * young))
        if hi < lo:
            lo, hi = last - timedelta(days=365.25 * max_age), first - timedelta(days=365.25 * min_age)
        return lo + timedelta(days=self.r.randrange(max(1, (hi - lo).days)))


def load_context(conn, province_code, area_id=None):
    prov = conn.execute("SELECT id, name, timezone FROM clinics.provinces WHERE code = %s",
                        [province_code]).fetchone()
    if not prov:
        raise SystemExit(f"no province with code {province_code}")
    # The whole province means its territories; a city is used only when asked for.
    where, params = (("a.id = %s", [area_id]) if area_id
                     else ("a.province_id = %s AND a.kind = 'TERRITORY'", [prov[0]]))
    rows = conn.execute(f"""
        SELECT a.id, a.name, a.kind, c.id, c.name, c.timezone, cs.name, s.id, s.username, s.category
        FROM clinics.areas a
        JOIN clinics.clinics c ON c.area_id = a.id AND c.status = 'ACTIVE'
        LEFT JOIN clinics.communes_sectors cs ON cs.id = c.commune_sector_id
        JOIN personnel.staff_assignments sa ON sa.clinic_id = c.id AND sa.ends_on IS NULL
        JOIN personnel.staff s ON s.id = sa.staff_id AND s.status = 'ACTIVE'
        WHERE {where}
        ORDER BY a.name, c.code, s.username""", params).fetchall()
    areas = {}
    for a_id, a_name, kind, clinic_id, clinic_name, tz, commune, staff_id, username, cat in rows:
        a = areas.setdefault(a_id, {"id": a_id, "name": a_name, "kind": kind, "clinics": {},
                                    "registrars": [], "communes": []})
        c = a["clinics"].setdefault(clinic_id, {"id": clinic_id, "name": clinic_name, "tz": tz,
                                                "commune": commune, "clinical": [], "maids": []})
        (c["maids"] if cat == "MAID" else c["clinical"]).append((staff_id, username))
    for area_id, staff_id, username in conn.execute("""
            SELECT sa.area_id, s.id, s.username FROM personnel.staff s
            JOIN personnel.staff_assignments sa ON sa.staff_id = s.id AND sa.ends_on IS NULL
            WHERE s.category = 'CIVIL_REGISTRAR' AND s.status = 'ACTIVE' AND sa.area_id = ANY(%s)""",
            [list(areas)]):
        areas[area_id]["registrars"].append((staff_id, username))
    for a in areas.values():
        a["clinics"] = [c for c in a["clinics"].values() if c["clinical"]]
    areas = {k: a for k, a in areas.items() if a["clinics"] and a["registrars"]}
    if not areas:
        raise SystemExit(f"{area_id or province_code}: no area with active clinic staff and a civil registrar")
    weights = {}
    with QUARTERS.open(newline="", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            weights[(r["area_id"], r["commune"])] = int(r["commune_population"] or 0) or 1
    for cs_id, a_id, commune, vq_id, quarter in conn.execute("""
            SELECT cs.id, cs.area_id, cs.name, vq.id, vq.name FROM clinics.communes_sectors cs
            JOIN clinics.villages_quarters vq ON vq.commune_sector_id = cs.id
            WHERE cs.area_id = ANY(%s) ORDER BY cs.name, vq.name""", [list(areas)]):
        communes = areas[a_id]["communes"]
        if not communes or communes[-1]["id"] != cs_id:
            communes.append({"id": cs_id, "name": commune, "quarters": [],
                             "weight": weights.get((a_id, commune), 1)})
        communes[-1]["quarters"].append((vq_id, quarter))
    nins = [n for (n,) in conn.execute("SELECT nin FROM family.parents WHERE nin IS NOT NULL")]
    return {"province_id": prov[0], "province_name": prov[1], "areas": list(areas.values()), "nins": nins}


def child_counts(rnd, couples, total):
    """Children per couple: 3..11, summing to total."""
    mean = total / couples
    counts = [max(3, min(11, round(rnd.gauss(mean, 1.8)))) for _ in range(couples)]
    while sum(counts) != total:
        i = rnd.randrange(couples)
        if sum(counts) < total and counts[i] < 11:
            counts[i] += 1
        elif sum(counts) > total and counts[i] > 3:
            counts[i] -= 1
    return counts


def generate(ctx, args):
    rnd = random.Random(args.seed)
    today = date.today()
    now = datetime.now(ZoneInfo("UTC"))
    g = Gen(rnd, today, ctx["nins"])
    start = today - timedelta(days=int(365.25 * 18) - 1)
    marker = args.marker
    if args.area:  # random sizes unless given
        args.children = args.children or rnd.randint(1001, 1600)
        args.single_mothers = args.single_mothers or rnd.randint(20, 45)
        args.unknown_fathers = args.unknown_fathers or args.single_mothers + rnd.randint(0, args.single_mothers)
        if not args.parents:
            couples = round((args.children - args.unknown_fathers) / rnd.uniform(5.0, 6.5))
            args.parents = 2 * couples + args.single_mothers
    if not args.single_mothers <= args.unknown_fathers <= 2 * args.single_mothers:
        raise SystemExit("--unknown-fathers must be between --single-mothers and twice that")
    singles_total = args.unknown_fathers
    singles = args.single_mothers
    couples = (args.parents - singles) // 2
    if couples * 2 + singles != args.parents:
        raise SystemExit("--parents minus --single-mothers must be even (couples)")
    couple_children = args.children - singles_total
    counts = child_counts(rnd, couples, couple_children)
    single_counts = [1] * singles
    for i in rnd.sample(range(singles), singles_total - singles):
        single_counts[i] += 1

    parents, children = [], []

    def make_parent(female, bdate, area, civil, ref, home):
        first = rnd.choice(FIRST_F if female else FIRST_M)
        last = g.family_name(female)
        post = rnd.choice([n for n in NAMES + (NAMES_F if female else []) if n != last])
        p = {
            "id": str(uuid.uuid4()), "ref": ref, "nin": g.nin() if rnd.random() < 0.85 else None,
            "first_names": first, "last_name": last, "post_names": post,
            "birth_date": bdate, "gender": "F" if female else "M", "civil_status": civil,
            "email": None, "phone": g.phone() if rnd.random() < 0.7 else None,
            "profession": rnd.choice(JOBS_F if female else JOBS_M),
            "address_territory": area["name"] if area["kind"] == "TERRITORY" else None,
            "address_city": area["name"] if area["kind"] == "CITY" else None,
            "address_province": ctx["province_name"], "address_commune_sector": None,
            "commune_sector_id": None, "address_quarter_village": None, "village_quarter_id": None,
            "address_number": None, **home,
            "territory_id": area["id"], "province_id": ctx["province_id"], "local_id": f"{marker}:{ref}",
        }
        if p["phone"] and rnd.random() < 0.08:
            p["email"] = f"{ascii_lower(first)}.{ascii_lower(last)}{rnd.randrange(10, 99)}@gmail.com"
        parents.append(p)
        return p

    def make_children(n, mother, father, area, ref_base, family_last, commune):
        """n children for one mother; returns them (dates already within 0-18 years)."""
        twins = min(n // 2, sum(1 for _ in range(n - 1) if rnd.random() < TWIN_RATE))
        dates = g.pregnancy_dates(n - twins, start)
        twin_at = set(rnd.sample(range(len(dates)), twins))
        home = rnd.choice([c for c in area["clinics"] if commune and c["commune"] == commune]
                          or area["clinics"])
        used_first, kids = set(), []
        for i, d in enumerate(dates):
            size = 2 if i in twin_at else 1
            clinic = home if rnd.random() < 0.8 else rnd.choice(area["clinics"])
            t = datetime(d.year, d.month, d.day, rnd.randrange(24), rnd.randrange(60))
            for order in range(1, size + 1):
                female = rnd.random() < 0.49
                pool = [x for x in (FIRST_F if female else FIRST_M) if x not in used_first]
                first = rnd.choice(pool)
                used_first.add(first)
                post = family_last if father and rnd.random() < 0.5 else rnd.choice(NAMES)
                last = g.family_name(female)
                kids.append({
                    "id": str(uuid.uuid4()), "ref": f"{ref_base}-{len(kids) + 1}",
                    "first_names": first, "last_name": last, "post_names": post if post != last else None,
                    "birth_datetime": t + timedelta(minutes=12 * (order - 1)),
                    "birth_place": clinic["name"], "gender": "F" if female else "M",
                    "birth_type": "TWIN" if size == 2 else "SINGLE", "birth_order": order,
                    "father_id": father["id"] if father else None, "mother_id": mother["id"],
                    "father_ref": father["ref"] if father else None, "mother_ref": mother["ref"],
                    "father_unknown": father is None,
                    "father_unknown_reason": None if father else rnd.choice(UNKNOWN_FATHER),
                    "clinic": clinic, "area": area,
                })
        return kids

    pref = 0
    for f in range(couples + singles):
        single = f >= couples
        area = rnd.choice(ctx["areas"])
        n = single_counts[f - couples] if single else counts[f]
        home, commune = {}, None
        if area["communes"]:
            cs = rnd.choices(area["communes"], weights=[c["weight"] for c in area["communes"]])[0]
            vq = rnd.choice(cs["quarters"])
            commune = cs["name"]
            home = {"address_commune_sector": cs["name"], "commune_sector_id": cs["id"],
                    "address_quarter_village": vq[1], "village_quarter_id": vq[0],
                    "address_number": str(rnd.randint(1, 250)) if rnd.random() < 0.6 else None}
        # Dates first (pregnancies), then parents old enough for all of them.
        pref += 1
        mref = f"P{pref:04d}"
        mother = make_parent(True, None, area,
                             rnd.choice(["celibataire"] * 6 + ["divorce", "veuf"]) if single
                             else ("marie" if rnd.random() < 0.85 else "celibataire"), mref, home)
        father = None
        if not single:
            pref += 1
            father = make_parent(False, None, area, mother["civil_status"], f"P{pref:04d}", home)
        kids = make_children(n, mother, father, area, f"C{f + 1:03d}",
                             father["last_name"] if father else None, commune)
        first, last = kids[0]["birth_datetime"].date(), kids[-1]["birth_datetime"].date()
        mother["birth_date"] = g.birth_date_for(first, last, 16, 45, young=17, old=30)
        if father:
            father["birth_date"] = mother["birth_date"] - timedelta(days=rnd.randrange(365, 365 * 12))
        children.extend(kids)

    # Registration, validation and certification times, then IDs in chronological order.
    for k in children:
        c = k["clinic"]
        tz = ZoneInfo(c["tz"])
        born = k["birth_datetime"].replace(tzinfo=tz)
        registered = min(born + timedelta(hours=rnd.randrange(2, 72)), now - timedelta(minutes=5))
        validated = registered if rnd.random() < 0.8 else min(registered + timedelta(hours=rnd.randrange(1, 48)), now)
        if rnd.random() < 0.8:
            reg_by = val_by = rnd.choice(c["clinical"])
        else:  # drafted by a maid, confirmed by a nurse or doctor
            reg_by, val_by = rnd.choice(c["maids"] or c["clinical"]), rnd.choice(c["clinical"])
        legal = validated + timedelta(days=rnd.randrange(*REGISTRAR_DELAY), hours=rnd.randrange(8))
        k.update(registered_at=registered, validated_at=validated, registered_by=reg_by[0],
                 registered_by_username=reg_by[1], validated_by=val_by[0],
                 legal_at=legal if legal < now else None,
                 registrar=rnd.choice(k["area"]["registrars"]),
                 birth_id=str(uuid.uuid4()), certificate_id=str(uuid.uuid4()))
    parents_by_id = {p["id"]: p for p in parents}
    for p in parents:
        p["created_at"] = None
    for k in sorted(children, key=lambda k: k["validated_at"]):
        for pid in (k["mother_id"], k["father_id"]):
            if pid and parents_by_id[pid]["created_at"] is None:
                parents_by_id[pid].update(created_at=k["registered_at"], created_by=k["registered_by"])
    return parents, children, marker


def assign_numbers(conn, children, province_code):
    seq = defaultdict(int)
    for prefix, (mx,) in [(p, conn.execute("SELECT max(system_id) FROM family.children WHERE system_id LIKE %s",
                                            [p + "%"]).fetchone())
                          for p in {f"PDL-{province_code}-{k['validated_at'].year}-" for k in children}]:
        seq[prefix] = int(mx.rsplit("-", 1)[1]) if mx else 0
    for k in sorted(children, key=lambda k: k["validated_at"]):
        prefix = f"PDL-{province_code}-{k['validated_at'].year}-"
        seq[prefix] += 1
        k["system_id"] = f"{prefix}{seq[prefix]:06d}"
    acts = defaultdict(int)
    for k in sorted((k for k in children if k["legal_at"]), key=lambda k: k["legal_at"]):
        prefix = f"{province_code}-{k['area']['id'].upper()}-{k['legal_at'].year}-"
        if prefix not in acts:
            mx = conn.execute("SELECT max(certificate_number) FROM family.birth_certificates "
                              "WHERE certificate_number LIKE %s", [prefix + "%"]).fetchone()[0]
            acts[prefix] = int(mx.rsplit("-", 1)[1]) if mx else 0
        acts[prefix] += 1
        k["act_number"] = f"{prefix}{acts[prefix]:06d}"


def insert(conn, parents, children, marker, province_code):
    conn.cursor().executemany("""
        INSERT INTO family.parents (id, nin, first_names, last_name, post_names, birth_date, gender,
            civil_status, email, phone, profession, address_number, address_quarter_village,
            address_commune_sector, address_territory, address_city, address_province, village_quarter_id,
            commune_sector_id, territory_id,
            province_id, created_by, updated_by, sync_status, local_id, created_at, updated_at)
        VALUES (%(id)s, %(nin)s, %(first_names)s, %(last_name)s, %(post_names)s, %(birth_date)s, %(gender)s,
            %(civil_status)s, %(email)s, %(phone)s, %(profession)s, %(address_number)s,
            %(address_quarter_village)s, %(address_commune_sector)s, %(address_territory)s, %(address_city)s,
            %(address_province)s, %(village_quarter_id)s, %(commune_sector_id)s, %(territory_id)s, %(province_id)s, %(created_by)s, %(created_by)s, 'SYNCED', %(local_id)s,
            %(created_at)s, %(created_at)s)""", parents)
    cur = conn.cursor()
    cur.executemany("""
        INSERT INTO family.children (id, system_id, first_names, last_name, post_names, birth_datetime,
            birth_place, gender, birth_type, birth_order, father_id, mother_id, father_unknown, mother_unknown,
            father_unknown_reason, created_by, updated_by, sync_status, local_id, created_at, updated_at)
        VALUES (%(id)s, %(system_id)s, %(first_names)s, %(last_name)s, %(post_names)s, %(birth_datetime)s,
            %(birth_place)s, %(gender)s, %(birth_type)s, %(birth_order)s, %(father_id)s, %(mother_id)s,
            %(father_unknown)s, false, %(father_unknown_reason)s, %(registered_by)s, %(validated_by)s,
            'SYNCED', %(local_id)s, %(registered_at)s, %(validated_at)s)""",
                    [dict(k, local_id=f"{marker}:{k['ref']}") for k in children])
    cur.executemany("""
        INSERT INTO family.births (id, child_id, health_center_id, registered_by, status, validated_by,
            validated_at, created_at, updated_at)
        VALUES (%(birth_id)s, %(id)s, %(clinic_id)s, %(registered_by)s, 'VALIDATED', %(validated_by)s,
            %(validated_at)s, %(registered_at)s, %(validated_at)s)""",
                    [dict(k, clinic_id=k["clinic"]["id"]) for k in children])
    cur.executemany("""
        INSERT INTO family.birth_certificates (id, birth_id, certificate_number, status, legal_status,
            issued_by, issued_at, validated_by, validated_at, created_at, updated_at)
        VALUES (%(certificate_id)s, %(birth_id)s, %(act)s, %(status)s, %(legal)s, %(validated_by)s,
            %(validated_at)s, %(registrar_id)s, %(legal_at)s, %(validated_at)s, %(updated)s)""",
                    [dict(k, act=k.get("act_number"), status="CERTIFIED" if k["legal_at"] else "DRAFT",
                          legal="LEGALLY_VALIDATED" if k["legal_at"] else "PRE_REGISTRATION",
                          registrar_id=k["registrar"][0] if k["legal_at"] else None,
                          updated=k["legal_at"] or k["validated_at"]) for k in children])
    audit(conn, "TEST_DATA_LOADED", marker, {
        "province": province_code, "areas": sorted({k["area"]["id"] for k in children}), "parents": len(parents), "children": len(children),
        "father_unknown": sum(k["father_unknown"] for k in children)})


def audit(conn, action, marker, values):
    conn.execute("""INSERT INTO audit.events (service, actor_type, actor_username, action, entity_type,
                        entity_id, result, new_values)
                    VALUES ('births', 'SYSTEM', 'load_test_families.py', %s, 'test_data', %s, 'SUCCESS', %s)""",
                 [action, marker, json.dumps(values)])


def export_xlsx(parents, children, out_dir):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    out_dir.mkdir(parents=True, exist_ok=True)
    pcols = ["parent_ref", "nin", "last_name", "post_names", "first_names", "birth_date", "gender",
             "civil_status", "phone", "email", "profession", "address_number", "address_quarter_village",
             "address_commune_sector", "address_territory", "address_city", "address_province"]
    ccols = ["child_ref", "system_id", "last_name", "post_names", "first_names", "birth_datetime", "birth_place",
             "gender", "birth_type", "birth_order", "mother_ref", "father_ref", "father_unknown",
             "father_unknown_reason", "territory", "clinic", "registered_by", "certificate_status", "act_number"]
    for name, cols, rows in [
        ("parents", pcols, [dict(p, parent_ref=p["ref"]) for p in parents]),
        ("children", ccols, [dict(k, child_ref=k["ref"], birth_datetime=k["birth_datetime"].strftime("%Y-%m-%d %H:%M"),
                                   father_unknown="OUI" if k["father_unknown"] else "NON",
                                   territory=k["area"]["name"], clinic=k["clinic"]["name"],
                                   registered_by=k["registered_by_username"],
                                   certificate_status="LEGALLY_VALIDATED" if k["legal_at"] else "PRE_REGISTRATION",
                                   act_number=k.get("act_number")) for k in children])]:
        wb = Workbook()
        ws = wb.active
        ws.title = name.capitalize()
        ws.append(cols)
        for c in ws[1]:
            c.font = Font(bold=True)
        for r in rows:
            ws.append([r.get(c) for c in cols])
        ws.freeze_panes = "A2"
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = max(len(str(c.value or "")) for c in col[:200]) + 2
        path = out_dir / f"{name}.xlsx"
        wb.save(path)
        print(f"wrote {path.relative_to(ROOT)}")


def summary(parents, children):
    by_area = defaultdict(lambda: [0, 0])
    parents_by_id = {p["id"]: p for p in parents}
    place = lambda p: p["address_commune_sector"] or p["address_territory"] or p["address_city"]  # noqa: E731
    for p in parents:
        by_area[place(p)][0] += 1
    for k in children:
        by_area[place(parents_by_id[k["mother_id"]])][1] += 1
    print(f"  parents: {len(parents)} ({sum(p['gender'] == 'M' for p in parents)} fathers, "
          f"{sum(p['gender'] == 'F' for p in parents)} mothers)")
    print(f"  children: {len(children)}, father unknown: {sum(k['father_unknown'] for k in children)}, "
          f"twins: {sum(k['birth_type'] == 'TWIN' for k in children)}")
    print(f"  born {min(k['birth_datetime'] for k in children):%Y-%m-%d} .. "
          f"{max(k['birth_datetime'] for k in children):%Y-%m-%d}")
    clinics = defaultdict(int)
    for k in children:
        clinics[k["clinic"]["name"]] += 1
    legal = sum(1 for k in children if k["legal_at"])
    print(f"  certificates: {legal} legally validated, {len(children) - legal} waiting for the civil registrar")
    for name, (np, nc) in sorted(by_area.items()):
        print(f"    {name:20} {np:4} parents {nc:5} children")
    if len(clinics) <= 10:
        for name, n in sorted(clinics.items()):
            print(f"    born at {name}: {n}")


def remove(conn, marker, yes):
    n_children = conn.execute("SELECT count(*) FROM family.children WHERE local_id LIKE %s", [marker + ":%"]).fetchone()[0]
    n_parents = conn.execute("SELECT count(*) FROM family.parents WHERE local_id LIKE %s", [marker + ":%"]).fetchone()[0]
    print(f"{marker}: {n_parents} parents, {n_children} children (with their births and certificates)")
    if not yes:
        print("nothing deleted; rerun with --yes")
        return
    conn.execute("DELETE FROM family.children WHERE local_id LIKE %s", [marker + ":%"])
    conn.execute("DELETE FROM family.parents WHERE local_id LIKE %s", [marker + ":%"])
    audit(conn, "TEST_DATA_REMOVED", marker, {"parents": n_parents, "children": n_children})
    print("deleted")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--province", default="KAO", help="province code (default KAO)")
    ap.add_argument("--area", help="one city or territory id instead of the whole province (random sizes)")
    ap.add_argument("--parents", type=int)
    ap.add_argument("--single-mothers", type=int)
    ap.add_argument("--children", type=int)
    ap.add_argument("--unknown-fathers", type=int, help="children of the single mothers")
    ap.add_argument("--seed", type=int, default=145)
    ap.add_argument("--remove", action="store_true", help="delete what a previous run loaded")
    ap.add_argument("--yes", action="store_true", help="really write to the database")
    args = ap.parse_args()
    args.province = args.province.upper()
    if not args.area:  # whole-province defaults
        for k, v in {"parents": 300, "single_mothers": 30, "children": 1000, "unknown_fathers": 33}.items():
            if getattr(args, k) is None:
                setattr(args, k, v)

    with psycopg.connect(bcs_db.conninfo()) as conn:
        if args.area:
            row = conn.execute("SELECT a.name, p.code FROM clinics.areas a JOIN clinics.provinces p "
                               "ON p.id = a.province_id WHERE a.id = %s", [args.area]).fetchone()
            if not row:
                raise SystemExit(f"unknown area {args.area!r}")
            args.province = row[1]
            label = re.sub(r"[^a-z0-9]", "", ascii_lower(row[0]))
        else:
            label = args.province.lower()
        marker = args.marker = f"seed-{label}"
        if args.remove:
            return remove(conn, marker, args.yes)
        if conn.execute("SELECT 1 FROM family.parents WHERE local_id LIKE %s LIMIT 1", [marker + ":%"]).fetchone():
            raise SystemExit(f"{marker} data is already loaded; remove it first with --remove --yes")
        ctx = load_context(conn, args.province, args.area)
        parents, children, marker = generate(ctx, args)
        assign_numbers(conn, children, args.province)
        print(f"{ctx['province_name']} ({args.province})" + (f", {ctx['areas'][0]['name']}" if args.area else "") + ":")
        summary(parents, children)
        export_xlsx(parents, children, ROOT / ".run-logs" / f"test-families-{label}")
        if not args.yes:
            print("nothing loaded; rerun with --yes")
            return
        insert(conn, parents, children, marker, args.province)
        print("loaded")


if __name__ == "__main__":
    main()
