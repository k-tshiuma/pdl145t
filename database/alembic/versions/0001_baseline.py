"""Baseline: five schemas, tables, integrity triggers, read views and grants.

Ownership (decisions 0001):
  admin, personnel, clinics -> Administration service (bcs_admin_svc)
  family                    -> Births service (bcs_births_svc)
  audit                     -> append-only, every service inserts
  Statistics (bcs_stats_svc) reads de-identified views only.

Revision ID: 0001
Revises:
Create Date: 2026-12-05
"""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

GROUP_ROLES = ("bcs_admin_svc", "bcs_births_svc", "bcs_stats_svc")

SCHEMAS = """
CREATE SCHEMA admin;
CREATE SCHEMA personnel;
CREATE SCHEMA clinics;
CREATE SCHEMA family;
CREATE SCHEMA audit;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
"""

CLINICS_GEO = """
CREATE TABLE clinics.provinces (
    id          uuid PRIMARY KEY,
    name        text NOT NULL UNIQUE,
    code        text NOT NULL UNIQUE,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- A territory or a city (ville); both sit directly under a province.
CREATE TABLE clinics.areas (
    id           text PRIMARY KEY,
    name         text NOT NULL,
    kind         text NOT NULL CHECK (kind IN ('TERRITORY', 'CITY')),
    province_id  uuid NOT NULL REFERENCES clinics.provinces (id) ON DELETE RESTRICT,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (province_id, kind, name)
);

CREATE TABLE clinics.communes_sectors (
    id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name     text NOT NULL,
    type     text NOT NULL CHECK (type IN ('commune', 'secteur', 'ville')),
    area_id  text NOT NULL REFERENCES clinics.areas (id) ON DELETE RESTRICT
);

CREATE TABLE clinics.villages_quarters (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name               text NOT NULL,
    commune_sector_id  uuid NOT NULL REFERENCES clinics.communes_sectors (id) ON DELETE RESTRICT
);
"""

ADMIN = """
CREATE TABLE admin.admins (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    national_id            text UNIQUE,
    service_number         text UNIQUE,
    first_name             text NOT NULL,
    last_name              text NOT NULL,
    post_name              text,
    address                text,
    email                  text,
    phone                  text,
    username               text NOT NULL,
    password_hash          text NOT NULL,
    role                   text NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'AUDITOR')),
    scope_province_id      uuid REFERENCES clinics.provinces (id) ON DELETE RESTRICT,
    scope_area_id          text REFERENCES clinics.areas (id) ON DELETE RESTRICT,
    status                 text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    failed_login_attempts  integer NOT NULL DEFAULT 0,
    locked_until           timestamptz,
    last_login             timestamptz,
    must_change_password   boolean NOT NULL DEFAULT true,
    perm_version           integer NOT NULL DEFAULT 1,
    created_by             uuid REFERENCES admin.admins (id) ON DELETE RESTRICT,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    -- Only ADMIN accounts carry a geographic scope, and at most one level of it.
    CHECK (role = 'ADMIN' OR (scope_province_id IS NULL AND scope_area_id IS NULL)),
    CHECK (scope_province_id IS NULL OR scope_area_id IS NULL)
);
CREATE UNIQUE INDEX admins_username_key ON admin.admins (lower(username));
CREATE UNIQUE INDEX admins_email_key ON admin.admins (lower(email)) WHERE email IS NOT NULL;

-- Refresh tokens for both admins and staff (issued by the Administration service).
CREATE TABLE admin.refresh_tokens (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_type  text NOT NULL CHECK (account_type IN ('ADMIN', 'STAFF')),
    account_id    uuid NOT NULL,
    token_hash    text NOT NULL UNIQUE,
    issued_at     timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL,
    revoked_at    timestamptz,
    replaced_by   uuid REFERENCES admin.refresh_tokens (id) ON DELETE SET NULL,
    ip_address    text,
    user_agent    text
);
CREATE INDEX refresh_tokens_account_idx ON admin.refresh_tokens (account_type, account_id);

-- There must always be at least one active super admin.
CREATE FUNCTION admin.ensure_active_super_admin() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM admin.admins WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE') THEN
        RAISE EXCEPTION 'at least one active SUPER_ADMIN must remain';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER admins_keep_super_admin
    AFTER UPDATE OR DELETE ON admin.admins
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.role = 'SUPER_ADMIN' AND OLD.status = 'ACTIVE')
    EXECUTE FUNCTION admin.ensure_active_super_admin();
"""

CLINICS = """
CREATE TABLE clinics.clinics (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name               text NOT NULL,
    code               text UNIQUE,
    area_id            text NOT NULL REFERENCES clinics.areas (id) ON DELETE RESTRICT,
    commune_sector_id  uuid REFERENCES clinics.communes_sectors (id) ON DELETE SET NULL,
    address            text,
    email              text,
    phone              text,
    director_name      text,
    latitude           numeric(9, 6) CHECK (latitude BETWEEN -90 AND 90),
    longitude          numeric(9, 6) CHECK (longitude BETWEEN -180 AND 180),
    status             text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_by         uuid REFERENCES admin.admins (id) ON DELETE RESTRICT,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clinics_area_idx ON clinics.clinics (area_id);
"""

PERSONNEL = """
CREATE TABLE personnel.staff (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    national_id            text UNIQUE,
    service_number         text UNIQUE,
    first_name             text NOT NULL,
    last_name              text NOT NULL,
    post_name              text,
    current_address        text,
    origin_address         text,
    email                  text,
    phone                  text,
    category               text NOT NULL CHECK (category IN ('DOCTOR', 'NURSE', 'MAID', 'CIVIL_REGISTRAR')),
    username               text NOT NULL,
    password_hash          text NOT NULL,
    status                 text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    failed_login_attempts  integer NOT NULL DEFAULT 0,
    locked_until           timestamptz,
    last_login             timestamptz,
    must_change_password   boolean NOT NULL DEFAULT true,
    perm_version           integer NOT NULL DEFAULT 1,
    employment_start_date  date,
    created_by             uuid REFERENCES admin.admins (id) ON DELETE RESTRICT,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_username_key ON personnel.staff (lower(username));
CREATE UNIQUE INDEX staff_email_key ON personnel.staff (lower(email)) WHERE email IS NOT NULL;

-- Clinic staff are assigned to a clinic; civil registrars to a territory or city.
CREATE TABLE personnel.staff_assignments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id    uuid NOT NULL REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    clinic_id   uuid REFERENCES clinics.clinics (id) ON DELETE RESTRICT,
    area_id     text REFERENCES clinics.areas (id) ON DELETE RESTRICT,
    starts_on   date NOT NULL DEFAULT current_date,
    ends_on     date,
    created_by  uuid REFERENCES admin.admins (id) ON DELETE RESTRICT,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((clinic_id IS NULL) <> (area_id IS NULL)),
    CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE UNIQUE INDEX staff_assignments_one_open ON personnel.staff_assignments (staff_id) WHERE ends_on IS NULL;

CREATE FUNCTION personnel.check_assignment_kind() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE cat text;
BEGIN
    SELECT category INTO cat FROM personnel.staff WHERE id = NEW.staff_id;
    IF cat = 'CIVIL_REGISTRAR' AND NEW.area_id IS NULL THEN
        RAISE EXCEPTION 'a CIVIL_REGISTRAR is assigned to a territory or city, not a clinic';
    ELSIF cat <> 'CIVIL_REGISTRAR' AND NEW.clinic_id IS NULL THEN
        RAISE EXCEPTION 'a % is assigned to a clinic', cat;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER staff_assignments_kind BEFORE INSERT OR UPDATE ON personnel.staff_assignments
    FOR EACH ROW EXECUTE FUNCTION personnel.check_assignment_kind();

-- One login namespace across admins and staff.
CREATE FUNCTION admin.ensure_username_free() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    IF TG_TABLE_SCHEMA = 'admin' THEN
        IF EXISTS (SELECT 1 FROM personnel.staff WHERE lower(username) = lower(NEW.username)) THEN
            RAISE EXCEPTION 'username % is already used by a staff account', NEW.username;
        END IF;
    ELSIF EXISTS (SELECT 1 FROM admin.admins WHERE lower(username) = lower(NEW.username)) THEN
        RAISE EXCEPTION 'username % is already used by an admin account', NEW.username;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER admins_username_free BEFORE INSERT OR UPDATE OF username ON admin.admins
    FOR EACH ROW EXECUTE FUNCTION admin.ensure_username_free();
CREATE TRIGGER staff_username_free BEFORE INSERT OR UPDATE OF username ON personnel.staff
    FOR EACH ROW EXECUTE FUNCTION admin.ensure_username_free();
"""

# Table and column names follow the existing Births schema so its repositories need
# few changes; `territory_id` holds a clinics.areas id (a territory or a city).
FAMILY = """
CREATE TABLE family.parents (
    id                       uuid PRIMARY KEY,
    nin                      text,
    first_names              text NOT NULL,
    last_name                text NOT NULL,
    post_names               text,
    birth_date               date,
    gender                   text CHECK (gender IN ('M', 'F')),
    civil_status             text CHECK (civil_status IN ('marie', 'celibataire', 'divorce', 'veuf')),
    email                    text,
    phone                    text,
    profession               text,
    address_avenue           text,
    address_number           text,
    address_quarter_village  text,
    address_commune_sector   text,
    address_territory        text,
    address_city             text,
    address_province         text,
    village_quarter_id       uuid REFERENCES clinics.villages_quarters (id) ON DELETE SET NULL,
    commune_sector_id        uuid REFERENCES clinics.communes_sectors (id) ON DELETE SET NULL,
    territory_id             text REFERENCES clinics.areas (id) ON DELETE SET NULL,
    province_id              uuid REFERENCES clinics.provinces (id) ON DELETE SET NULL,
    created_by               uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    updated_by               uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    sync_status              text NOT NULL DEFAULT 'LOCAL' CHECK (sync_status IN ('LOCAL', 'PENDING', 'SYNCED', 'CONFLICT')),
    local_id                 text,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX parents_nin_key ON family.parents (nin) WHERE nin IS NOT NULL;

CREATE TABLE family.children (
    id                     uuid PRIMARY KEY,
    system_id              text UNIQUE,
    first_names            text NOT NULL,
    last_name              text NOT NULL,
    post_names             text,
    birth_datetime         timestamp NOT NULL,  -- local clinic time, no time zone
    birth_place            text,
    gender                 text CHECK (gender IN ('M', 'F', 'INDETERMINE')),
    birth_type             text NOT NULL DEFAULT 'SINGLE' CHECK (birth_type IN ('SINGLE', 'TWIN', 'TRIPLET', 'OTHER')),
    birth_order            integer DEFAULT 1,
    father_id              uuid REFERENCES family.parents (id) ON DELETE SET NULL,
    mother_id              uuid REFERENCES family.parents (id) ON DELETE SET NULL,
    father_unknown         boolean NOT NULL DEFAULT false,
    mother_unknown         boolean NOT NULL DEFAULT false,
    father_unknown_reason  text,
    mother_unknown_reason  text,
    created_by             uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    updated_by             uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    sync_status            text NOT NULL DEFAULT 'LOCAL' CHECK (sync_status IN ('LOCAL', 'PENDING', 'SYNCED', 'CONFLICT')),
    local_id               text,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE family.births (
    id                   uuid PRIMARY KEY,
    child_id             uuid NOT NULL REFERENCES family.children (id) ON DELETE CASCADE,
    health_center_id     uuid NOT NULL REFERENCES clinics.clinics (id) ON DELETE RESTRICT,
    registered_by        uuid NOT NULL REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    status               text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_PROGRESS', 'VALIDATED', 'CANCELLED')),
    validated_by         uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    validated_at         timestamptz,
    cancellation_reason  text,
    draft_data           jsonb,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX births_clinic_idx ON family.births (health_center_id);

CREATE TABLE family.clinical_examinations (
    id                          uuid PRIMARY KEY,
    birth_id                    uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
    apgar_1min                  integer CHECK (apgar_1min BETWEEN 0 AND 10),
    apgar_5min                  integer CHECK (apgar_5min BETWEEN 0 AND 10),
    apgar_notes                 text,
    physical_exam_done          boolean NOT NULL DEFAULT false,
    physical_exam_datetime      timestamp,
    physical_exam_professional  text,
    physical_exam_results       text,
    physical_exam_notes         text,
    blood_group                 text CHECK (blood_group IN ('A', 'B', 'AB', 'O', 'UNKNOWN')),
    blood_rhesus                text CHECK (blood_rhesus IN ('POS', 'NEG', 'UNKNOWN')),
    blood_status                text NOT NULL DEFAULT 'NOT_DONE' CHECK (blood_status IN ('DONE', 'NOT_DONE', 'UNKNOWN')),
    pulse_oximetry_done         boolean NOT NULL DEFAULT false,
    pulse_oximetry_value        double precision,
    pulse_oximetry_notes        text,
    created_by                  uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    updated_by                  uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    updated_at                  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE family.screenings (
    id                  uuid PRIMARY KEY,
    birth_id            uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
    type                text NOT NULL CHECK (type IN ('GUTHRIE', 'AUDITORY', 'BILIRUBIN', 'OTHER')),
    done                boolean NOT NULL DEFAULT false,
    screening_datetime  timestamp,
    method              text,
    result              text,
    value               double precision,
    unit                text,
    notes               text,
    professional        text,
    created_by          uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE family.vaccines (
    id                         uuid PRIMARY KEY,
    birth_id                   uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
    vaccine_type               text NOT NULL CHECK (vaccine_type IN ('HEPATITIS_B', 'BCG', 'OTHER')),
    administered               boolean NOT NULL DEFAULT false,
    administered_at            timestamp,
    professional               text,
    health_center_id           uuid REFERENCES clinics.clinics (id) ON DELETE RESTRICT,
    batch_number               text,
    notes                      text,
    non_administration_reason  text,
    created_by                 uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    created_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE family.care (
    id                         uuid PRIMARY KEY,
    birth_id                   uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
    care_type                  text NOT NULL CHECK (care_type IN ('VITAMIN_K', 'OPHTHALMIC_OINTMENT', 'OTHER')),
    administered               boolean NOT NULL DEFAULT false,
    administered_at            timestamp,
    product                    text,
    notes                      text,
    non_administration_reason  text,
    created_by                 uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    created_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE family.birth_certificates (
    id                  uuid PRIMARY KEY,
    birth_id            uuid NOT NULL REFERENCES family.births (id) ON DELETE CASCADE,
    certificate_number  text UNIQUE,
    pdf_path            text,
    pdf_hash            text,
    qr_code_data        text,
    status              text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING_VALIDATION', 'CERTIFIED', 'REJECTED', 'CANCELLED')),
    legal_status        text NOT NULL DEFAULT 'PRE_REGISTRATION' CHECK (legal_status IN ('PRE_REGISTRATION', 'SUBMITTED', 'LEGALLY_VALIDATED')),
    issued_by           uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    issued_at           timestamptz,
    validated_by        uuid REFERENCES personnel.staff (id) ON DELETE RESTRICT,
    validated_at        timestamptz,
    rejection_reason    text,
    notes               text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX birth_certificates_birth_idx ON family.birth_certificates (birth_id);
"""

AUDIT = """
CREATE TABLE audit.events (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    seq             bigint NOT NULL UNIQUE,
    occurred_at     timestamptz NOT NULL DEFAULT now(),
    service         text NOT NULL CHECK (service IN ('admin', 'births', 'statistics', 'legacy')),
    actor_type      text NOT NULL CHECK (actor_type IN ('ADMIN', 'STAFF', 'SYSTEM', 'ANONYMOUS')),
    actor_id        uuid,
    actor_username  text,
    action          text NOT NULL,
    entity_type     text,
    entity_id       text,
    clinic_id       uuid,
    result          text NOT NULL DEFAULT 'SUCCESS' CHECK (result IN ('SUCCESS', 'FAILURE', 'PARTIAL')),
    error_message   text,
    ip_address      text,
    user_agent      text,
    request_id      text,
    old_values      jsonb,
    new_values      jsonb,
    prev_hash       text,
    hash            text NOT NULL
);
CREATE INDEX events_occurred_idx ON audit.events (occurred_at);
CREATE INDEX events_actor_idx ON audit.events (actor_type, actor_id);
CREATE INDEX events_entity_idx ON audit.events (entity_type, entity_id);

CREATE FUNCTION audit.event_hash(e audit.events) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(
        e.seq, to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
        e.service, e.actor_type, e.actor_id, e.actor_username, e.action, e.entity_type,
        e.entity_id, e.clinic_id, e.result, e.error_message, e.ip_address, e.user_agent,
        e.request_id, e.old_values, e.new_values, e.prev_hash
    )::text, 'UTF8')), 'hex')
$$;

-- Chain each event to the previous one so edits or deletions are detectable.
CREATE FUNCTION audit.chain_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE last audit.events;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('audit.events'));
    SELECT * INTO last FROM audit.events ORDER BY seq DESC LIMIT 1;
    NEW.seq := coalesce(last.seq, 0) + 1;
    NEW.prev_hash := last.hash;
    NEW.hash := audit.event_hash(NEW);
    RETURN NEW;
END $$;
CREATE TRIGGER events_chain BEFORE INSERT ON audit.events
    FOR EACH ROW EXECUTE FUNCTION audit.chain_event();

CREATE FUNCTION audit.reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit.events is append-only';
END $$;
CREATE TRIGGER events_no_update BEFORE UPDATE OR DELETE ON audit.events
    FOR EACH ROW EXECUTE FUNCTION audit.reject_change();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON audit.events
    FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();

-- Returns the seq of the first event whose hash does not match, or NULL if intact.
CREATE FUNCTION audit.verify_chain() RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE e audit.events; prev text := NULL;
BEGIN
    FOR e IN SELECT * FROM audit.events ORDER BY seq LOOP
        IF e.prev_hash IS DISTINCT FROM prev OR e.hash <> audit.event_hash(e) THEN
            RETURN e.seq;
        END IF;
        prev := e.hash;
    END LOOP;
    RETURN NULL;
END $$;
"""

VIEWS = """
CREATE VIEW clinics.v_geo AS
SELECT a.id AS area_id, a.name AS area_name, a.kind AS area_kind,
       p.id AS province_id, p.name AS province_name, p.code AS province_code
FROM clinics.areas a JOIN clinics.provinces p ON p.id = a.province_id;

CREATE VIEW clinics.v_clinics AS
SELECT c.id, c.name, c.code, c.status, c.address, c.phone, c.email,
       g.area_id, g.area_name, g.area_kind, g.province_id, g.province_name
FROM clinics.clinics c JOIN clinics.v_geo g ON g.area_id = c.area_id;

-- No national IDs, contact details or credentials.
CREATE VIEW personnel.v_staff_directory AS
SELECT s.id, s.username, s.first_name, s.last_name, s.category, s.status,
       a.clinic_id, a.area_id
FROM personnel.staff s
LEFT JOIN personnel.staff_assignments a ON a.staff_id = s.id AND a.ends_on IS NULL;

-- De-identified views for statistics: no names, national IDs or contact details.
CREATE VIEW family.v_stats_births AS
SELECT b.id AS birth_id, b.status, c.birth_datetime::date AS birth_date, c.gender,
       c.birth_type, b.health_center_id AS clinic_id, cl.area_id, a.province_id,
       b.created_at AS registered_at
FROM family.births b
JOIN family.children c ON c.id = b.child_id
JOIN clinics.clinics cl ON cl.id = b.health_center_id
JOIN clinics.areas a ON a.id = cl.area_id;

CREATE VIEW family.v_stats_parents AS
SELECT p.id AS parent_id, p.gender, extract(year FROM p.birth_date)::int AS birth_year,
       p.territory_id AS area_id, coalesce(p.province_id, a.province_id) AS province_id
FROM family.parents p
LEFT JOIN clinics.areas a ON a.id = p.territory_id;
"""

GRANTS = """
DO $$ BEGIN EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()); END $$;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO bcs_admin_svc, bcs_births_svc, bcs_stats_svc', current_database()); END $$;

-- Administration: owns admin, personnel, clinics; reads family aggregates.
GRANT USAGE ON SCHEMA admin, personnel, clinics, family, audit TO bcs_admin_svc;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA admin, personnel, clinics TO bcs_admin_svc;
GRANT SELECT ON family.v_stats_births, family.v_stats_parents TO bcs_admin_svc;
GRANT SELECT, INSERT ON audit.events TO bcs_admin_svc;
GRANT EXECUTE ON FUNCTION audit.verify_chain() TO bcs_admin_svc;

-- Births: owns family; reads geography, clinics and the staff directory.
GRANT USAGE ON SCHEMA family, clinics, personnel, audit TO bcs_births_svc;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA family TO bcs_births_svc;
REVOKE ALL ON family.v_stats_births, family.v_stats_parents FROM bcs_births_svc;
GRANT SELECT ON family.v_stats_births, family.v_stats_parents TO bcs_births_svc;
GRANT SELECT ON clinics.v_geo, clinics.v_clinics, personnel.v_staff_directory TO bcs_births_svc;
GRANT INSERT ON audit.events TO bcs_births_svc;

-- Statistics: de-identified views and geography only.
GRANT USAGE ON SCHEMA family, clinics, audit TO bcs_stats_svc;
GRANT SELECT ON family.v_stats_births, family.v_stats_parents, clinics.v_geo, clinics.v_clinics TO bcs_stats_svc;
GRANT INSERT ON audit.events TO bcs_stats_svc;
"""


def upgrade():
    for role in GROUP_ROLES:
        op.execute(
            f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') "
            f"THEN CREATE ROLE {role} NOLOGIN; END IF; END $$;"
        )
    for block in (SCHEMAS, CLINICS_GEO, ADMIN, CLINICS, PERSONNEL, FAMILY, AUDIT, VIEWS, GRANTS):
        op.execute(block)


def downgrade():
    op.execute("DROP SCHEMA IF EXISTS audit, family, personnel, clinics, admin CASCADE;")
    for role in GROUP_ROLES:
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN "
            f"EXECUTE format('REVOKE ALL ON DATABASE %I FROM {role}', current_database()); "
            f"DROP ROLE {role}; END IF; END $$;"
        )
