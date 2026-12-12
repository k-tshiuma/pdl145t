import { Knex } from 'knex';
import { z } from 'zod';
import { NotFoundError } from '../utils/errors';

/**
 * The clinic's records, read-only: births, parents, certificates and drafts of the user's own
 * clinic over a period, by **date of birth** (in the clinic's wall time, as entered).
 *
 * - births: every birth of the clinic, rejected or cancelled ones excluded;
 * - parents: the distinct fathers and mothers of those births;
 * - certificates: the acts of those births (pre-registration, validated or refused; not cancelled);
 * - drafts: births a maid registered that a doctor or nurse has not confirmed yet.
 *
 * The dashboard counts use the same queries, so a tile always matches its list.
 */

export const RECORD_KINDS = ['births', 'parents', 'certificates', 'drafts'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ');
export const periodSchema = z.object({
  period: z.enum(['today', 'month', 'year', 'range']).default('month'),
  from: day.optional(),
  to: day.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
}).refine((q) => q.period !== 'range' || (q.from && q.to && q.from <= q.to), {
  message: 'Indiquez une période valide (date de début ≤ date de fin)', path: ['from'],
});
export type PeriodQuery = z.infer<typeof periodSchema>;

export const PAGE_SIZE = 10;
const DIRECTORY = 'personnel.v_staff_directory';

/** Today's date (YYYY-MM-DD) in a time zone. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/** First and last day of the period, in the clinic's calendar. */
export function periodBounds(q: Pick<PeriodQuery, 'period' | 'from' | 'to'>, timeZone: string): { from: string; to: string } {
  const today = todayIn(timeZone);
  if (q.period === 'today') return { from: today, to: today };
  if (q.period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  if (q.period === 'range') return { from: q.from!, to: q.to! };
  const [y, m] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(last).padStart(2, '0')}` };
}

const staffName = (alias: string) => `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE trim(${alias}.first_name || ' ' || ${alias}.last_name) END`;
/** Legal state of an act as the clinic sees it. */
const ACT_STATE = `CASE WHEN bc.id IS NULL THEN NULL
  WHEN bc.status = 'CANCELLED' THEN 'CANCELLED'
  WHEN bc.legal_status = 'LEGALLY_VALIDATED' THEN 'VALIDATED'
  WHEN bc.refused_at IS NOT NULL THEN 'REFUSED'
  ELSE 'PRE_REGISTRATION' END`;
const BIRTH_AT = `to_char(c.birth_datetime, 'YYYY-MM-DD"T"HH24:MI')`;

export class RecordsService {
  constructor(private readonly db: Knex) {}

  async clinicTimezone(clinicId: string): Promise<string> {
    const c = await this.db('clinics.v_clinics').where({ id: clinicId }).first('timezone');
    return c?.timezone || 'Africa/Kinshasa';
  }

  /** Births of the clinic born in [from, to], rejected or cancelled ones excluded. */
  private births(clinicId: string, b: { from: string; to: string }) {
    return this.db('family.births as b')
      .join('family.children as c', 'c.id', 'b.child_id')
      .where('b.health_center_id', clinicId)
      .whereNot('b.status', 'CANCELLED')
      .where('c.birth_datetime', '>=', b.from)
      .where('c.birth_datetime', '<', nextDay(b.to));
  }

  private parentLinks(clinicId: string, b: { from: string; to: string }) {
    return this.births(clinicId, b).whereNotNull('c.father_id')
      .select('c.father_id as parent_id', this.db.raw(`'FATHER' as role`), 'c.birth_datetime')
      .unionAll(this.births(clinicId, b).whereNotNull('c.mother_id')
        .select('c.mother_id as parent_id', this.db.raw(`'MOTHER' as role`), 'c.birth_datetime'));
  }

  private certificates(clinicId: string, b: { from: string; to: string }) {
    return this.births(clinicId, b)
      .join('family.birth_certificates as bc', 'bc.birth_id', 'b.id')
      .whereNot('bc.status', 'CANCELLED');
  }

  private drafts(clinicId: string, b: { from: string; to: string }) {
    return this.births(clinicId, b).where('b.status', 'DRAFT');
  }

  /** The four counts of the dashboard, for the period. */
  async counts(clinicId: string, q: Pick<PeriodQuery, 'period' | 'from' | 'to'>) {
    const bounds = periodBounds(q, await this.clinicTimezone(clinicId));
    const one = async (query: Knex.QueryBuilder) => Number((await query)?.count ?? 0);
    return {
      period: bounds,
      birthsThisMonth: await one(this.births(clinicId, bounds).count('* as count').first()),
      parentsRegistered: await one(this.db.from(this.parentLinks(clinicId, bounds).as('l')).countDistinct('parent_id as count').first()),
      certificatesGenerated: await one(this.certificates(clinicId, bounds).count('* as count').first()),
      certificatesDraft: await one(this.drafts(clinicId, bounds).count('* as count').first()),
    };
  }

  /** One page (10 rows) of a list, with the total. */
  async list(kind: RecordKind, clinicId: string, q: PeriodQuery) {
    const bounds = periodBounds(q, await this.clinicTimezone(clinicId));
    const offset = (q.page - 1) * PAGE_SIZE;
    const page = async (base: Knex.QueryBuilder, total: Knex.QueryBuilder, order: (qb: Knex.QueryBuilder) => Knex.QueryBuilder) => {
      const [{ count }] = await total;
      const rows = await order(base).limit(PAGE_SIZE).offset(offset);
      return { period: bounds, page: q.page, pageSize: PAGE_SIZE, total: Number(count), rows };
    };

    if (kind === 'parents') {
      const links = this.parentLinks(clinicId, bounds);
      const grouped = this.db.from(links.as('l')).groupBy('parent_id')
        .select('parent_id', this.db.raw('array_agg(DISTINCT role) as roles'), this.db.raw('count(*)::int as births'),
                this.db.raw(`to_char(max(birth_datetime), 'YYYY-MM-DD"T"HH24:MI') as last_birth`));
      return page(
        this.db.from(grouped.as('g')).join('family.parents as p', 'p.id', 'g.parent_id')
          .select('p.id', 'p.first_names', 'p.last_name', 'p.post_names', 'p.nin', 'p.phone', 'p.birth_date',
                  'g.roles', 'g.births', 'g.last_birth'),
        this.db.from(links.clone().as('l')).countDistinct('parent_id as count'),
        (qb) => qb.orderBy([{ column: 'g.last_birth', order: 'desc' }, { column: 'p.last_name' }]),
      );
    }

    const base = kind === 'certificates' ? this.certificates(clinicId, bounds)
      : kind === 'drafts' ? this.drafts(clinicId, bounds) : this.births(clinicId, bounds);
    const total = base.clone().count('* as count');
    const rows = base
      .leftJoin('family.parents as m', 'm.id', 'c.mother_id')
      .leftJoin(`${DIRECTORY} as reg`, 'reg.id', 'b.registered_by')
      .select('b.id as birth_id', 'b.status as birth_status', 'b.created_at as registered_at',
              this.db.raw(`${staffName('reg')} as registered_by`),
              'c.system_id', 'c.first_names', 'c.last_name', 'c.post_names', 'c.gender',
              this.db.raw(`${BIRTH_AT} as birth_datetime`),
              this.db.raw(`CASE WHEN c.mother_unknown THEN NULL ELSE trim(m.first_names || ' ' || m.last_name) END as mother`));
    if (kind === 'certificates') {
      rows.leftJoin(`${DIRECTORY} as iss`, 'iss.id', 'bc.issued_by')
        .leftJoin(`${DIRECTORY} as val`, 'val.id', 'bc.validated_by')
        .select('bc.id as certificate_id', 'bc.certificate_number', 'bc.issued_at', 'bc.validated_at', 'bc.refused_at',
                this.db.raw(`${staffName('iss')} as issued_by`), this.db.raw(`${staffName('val')} as validated_by`),
                this.db.raw(`${ACT_STATE} as act_state`));
      return page(rows, total, (qb) => qb.orderBy([{ column: 'bc.issued_at', order: 'desc' }]));
    }
    rows.leftJoin('family.birth_certificates as bc', 'bc.birth_id', 'b.id')
      .select(this.db.raw(`${ACT_STATE} as act_state`));
    return page(rows, total, (qb) => qb.orderBy([{ column: 'c.birth_datetime', order: 'desc' }]));
  }

  /** Everything about one birth of the clinic: child, parents, clinical data, certificate. */
  async birth(birthId: string, clinicId: string) {
    const row = await this.db('family.births as b')
      .join('family.children as c', 'c.id', 'b.child_id')
      .leftJoin(`${DIRECTORY} as reg`, 'reg.id', 'b.registered_by')
      .leftJoin(`${DIRECTORY} as conf`, 'conf.id', 'b.validated_by')
      .where('b.id', birthId).andWhere('b.health_center_id', clinicId)
      .first('b.id', 'b.status', 'b.created_at', 'b.recorded_at', 'b.validated_at', 'b.cancellation_reason',
             this.db.raw(`${staffName('reg')} as registered_by`), this.db.raw(`${staffName('conf')} as confirmed_by`),
             'c.id as child_id', 'c.system_id', 'c.first_names', 'c.last_name', 'c.post_names', 'c.gender',
             this.db.raw(`${BIRTH_AT} as birth_datetime`), 'c.birth_place', 'c.birth_type', 'c.birth_order',
             'c.father_id', 'c.mother_id', 'c.father_unknown', 'c.mother_unknown',
             'c.father_unknown_reason', 'c.mother_unknown_reason');
    if (!row) throw new NotFoundError('Dossier de naissance');

    const parentCols = ['id', 'nin', 'first_names', 'last_name', 'post_names', 'birth_date', 'civil_status', 'phone',
                        'email', 'profession', 'address_avenue', 'address_number', 'address_quarter_village',
                        'address_commune_sector', 'address_territory', 'address_city', 'address_province'];
    const parent = (id: string | null) => (id ? this.db('family.parents').where({ id }).first(parentCols) : null);
    const wall = (col: string) => this.db.raw(`to_char(${col}, 'YYYY-MM-DD"T"HH24:MI') as ${col.split('.').pop()}`);

    const [father, mother, clinical, vaccines, care, certificate] = await Promise.all([
      parent(row.father_id),
      parent(row.mother_id),
      this.db('family.clinical_examinations').where({ birth_id: birthId }).first(
        'apgar_1min', 'apgar_5min', 'apgar_notes', 'physical_exam_done', wall('physical_exam_datetime'),
        'physical_exam_professional', 'physical_exam_results', 'physical_exam_notes', 'blood_group', 'blood_rhesus',
        'pulse_oximetry_done', 'pulse_oximetry_value', 'pulse_oximetry_notes'),
      this.db('family.vaccines').where({ birth_id: birthId }).orderBy('vaccine_type')
        .select('vaccine_type', 'administered', wall('administered_at'), 'batch_number', 'notes', 'non_administration_reason'),
      this.db('family.care').where({ birth_id: birthId }).orderBy('care_type')
        .select('care_type', 'administered', wall('administered_at'), 'product', 'notes', 'non_administration_reason'),
      this.db('family.birth_certificates as bc')
        .leftJoin(`${DIRECTORY} as iss`, 'iss.id', 'bc.issued_by')
        .leftJoin(`${DIRECTORY} as val`, 'val.id', 'bc.validated_by')
        .leftJoin(`${DIRECTORY} as ref`, 'ref.id', 'bc.refused_by')
        .where('bc.birth_id', birthId)
        .first('bc.id', 'bc.certificate_number', 'bc.issued_at', 'bc.validated_at', 'bc.refused_at',
               'bc.rejection_reason', 'bc.notes',
               this.db.raw(`${staffName('iss')} as issued_by`), this.db.raw(`${staffName('val')} as validated_by`),
               this.db.raw(`${staffName('ref')} as refused_by`), this.db.raw(`${ACT_STATE} as act_state`)),
    ]);

    const { father_id: _f, mother_id: _m, ...birth } = row;
    return { birth, father: father ?? null, mother: mother ?? null, clinical: clinical ?? null, vaccines, care,
             certificate: certificate ?? null };
  }

  /** A parent with their children born at the clinic; not found if none was. */
  async parent(parentId: string, clinicId: string) {
    const children = await this.db('family.children as c')
      .join('family.births as b', 'b.child_id', 'c.id')
      .leftJoin('family.birth_certificates as bc', 'bc.birth_id', 'b.id')
      .where('b.health_center_id', clinicId)
      .andWhere((q) => q.where('c.father_id', parentId).orWhere('c.mother_id', parentId))
      .orderBy('c.birth_datetime', 'desc')
      .select('b.id as birth_id', 'b.status as birth_status', 'c.system_id', 'c.first_names', 'c.last_name',
              'c.post_names', 'c.gender', this.db.raw(`${BIRTH_AT} as birth_datetime`),
              this.db.raw(`CASE WHEN c.father_id = ? THEN 'FATHER' ELSE 'MOTHER' END as role`, [parentId]),
              this.db.raw(`${ACT_STATE} as act_state`));
    if (children.length === 0) throw new NotFoundError('Parent');
    const parent = await this.db('family.parents').where({ id: parentId }).first(
      'id', 'nin', 'first_names', 'last_name', 'post_names', 'birth_date', 'gender', 'civil_status', 'phone', 'email',
      'profession', 'address_avenue', 'address_number', 'address_quarter_village', 'address_commune_sector',
      'address_territory', 'address_city', 'address_province', 'created_at');
    if (!parent) throw new NotFoundError('Parent');
    return { parent, children };
  }
}
