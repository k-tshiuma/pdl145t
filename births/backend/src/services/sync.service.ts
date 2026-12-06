import { Knex } from 'knex';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { createParentSchema } from '../controllers/parents.controller';
import { JWTPayload } from '../auth/jwt.utils';
import { PDFService } from './pdf.service';
import { logger } from '../utils/logger';

/**
 * Registration sync (Phase 7). The Births UI submits every completed registration here,
 * online at once or later from the device's offline queue. Each registration carries an
 * id generated on the device; with family.sync_receipts this makes the call idempotent.
 *
 * Rules:
 * - the 24-hour declaration rule is checked against the time the registration was
 *   made on the device (recorded_at), not the time it reaches the server;
 * - a doctor's or nurse's registration is validated and gets its certificate; a maid's
 *   is kept as a draft for a doctor or nurse to confirm (decision 0001);
 * - a new parent whose national ID number already exists is linked to the existing
 *   record; a parent matching another by name and birth date is created and flagged
 *   for review, never merged automatically.
 */

const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/;
const NAME = /^[A-Za-zÀ-ÿ\s'-]+$/;
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);
const optText = (max = 500) => z.preprocess(blank, z.string().max(max).optional());
const optDate = z.preprocess(blank, z.string().regex(DATE, 'Date invalide').optional());
const optNumber = (min: number, max: number) => z.preprocess(blank, z.coerce.number().min(min).max(max).optional());
// The forms' Oui/Non radio buttons send 'yes' / 'no' (also kept that way in offline queues).
const YES_NO: Record<string, boolean> = { yes: true, no: false, true: true, false: false };
const optBool = z.preprocess(
  (v) => (typeof v === 'string' && v.toLowerCase() in YES_NO ? YES_NO[v.toLowerCase()] : blank(v)),
  z.boolean().optional());

const parentRef = z.union([
  z.object({ id: z.string().uuid() }),                                         // chosen from the search
  z.object({ client_id: z.string().uuid(), data: createParentSchema }),         // entered on the device
]).nullable().optional();

const clinicalSchema = z.object({
  physical_exam_done: optBool,
  exam_date: optDate,
  exam_professional: optText(150),
  physical_exam_notes: optText(),
  apgar_1min: optNumber(0, 10),
  apgar_5min: optNumber(0, 10),
  apgar_notes: optText(),
  blood_group: z.preprocess(blank, z.enum(['A', 'B', 'AB', 'O', 'UNKNOWN']).optional()),
  blood_rhesus: z.preprocess(blank, z.enum(['POS', 'NEG', 'UNKNOWN']).optional()),
  pulse_oximetry_value: optNumber(0, 100),
  pulse_oximetry_notes: optText(),
});

const vaccinesSchema = z.object({
  hepatitis_b_administered: optBool, hepatitis_b_date: optDate, hepatitis_b_batch: optText(60), hepatitis_b_reason: optText(),
  bcg_administered: optBool, bcg_date: optDate, bcg_batch: optText(60),
  vitamin_k_administered: optBool, vitamin_k_date: optDate, vitamin_k_product: optText(100),
  ophthalmic_administered: optBool, ophthalmic_date: optDate, ophthalmic_notes: optText(),
});

export const registrationSchema = z.object({
  client_id: z.string().uuid(),
  recorded_at: z.string().datetime({ offset: true }),
  offline: z.boolean().default(false),
  father: parentRef,
  mother: parentRef,
  father_unknown: z.boolean().default(false),
  mother_unknown: z.boolean().default(false),
  father_unknown_reason: optText(300),
  mother_unknown_reason: optText(300),
  child: z.object({
    first_names: z.string().trim().min(2, 'Prénom(s) requis').regex(NAME, 'Le prénom ne doit contenir que des lettres'),
    last_name: z.string().trim().min(2, 'Nom requis').regex(NAME, 'Le nom ne doit contenir que des lettres'),
    post_names: z.preprocess(blank, z.string().trim().regex(NAME).optional()),
    birth_datetime: z.string().regex(DATE, 'Date de naissance invalide'),
    birth_place: optText(200),
    gender: z.preprocess(blank, z.enum(['M', 'F', 'INDETERMINE']).optional()),
    birth_type: z.preprocess(blank, z.enum(['SINGLE', 'TWIN', 'TRIPLET', 'OTHER']).default('SINGLE')),
    birth_order: z.preprocess(blank, z.coerce.number().int().positive().default(1)),
  }),
  clinical: clinicalSchema.nullable().optional(),
  vaccines: vaccinesSchema.nullable().optional(),
});
export type Registration = z.infer<typeof registrationSchema>;

export interface SyncResult {
  client_id: string | null;
  status: 'created' | 'saved_as_draft' | 'already_received' | 'rejected';
  birth_id?: string;
  child_system_id?: string | null;
  certificate_id?: string | null;
  warnings?: Record<string, unknown>[];
  error?: string;
}

class Rejected extends Error {}

interface ReviewFlag {
  kind: 'NIN_LINK' | 'POSSIBLE_DUPLICATE';
  role: 'father' | 'mother';
  parent_id: string;
  candidate_id?: string;
  entered?: Record<string, unknown>;
}

const capitalize = (s?: string | null) =>
  s ? s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') : s;

/** Minutes east of UTC in an ISO timestamp ('+02:00' → 120, 'Z' → 0). */
function offsetMinutes(iso: string): number {
  const m = iso.match(/([+-])(\d{2}):(\d{2})$/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** Next PDL-<province>-<year>-<seq> for the clinic's province, serialised per prefix. */
export async function nextSystemId(trx: Knex.Transaction, clinicId: string): Promise<string> {
  const geo = await trx('clinics.v_clinics as c').join('clinics.v_geo as g', 'g.area_id', 'c.area_id')
    .where('c.id', clinicId).first('g.province_code');
  const prefix = `PDL-${String(geo?.province_code ?? 'XXX').toUpperCase().slice(0, 3)}-${new Date().getFullYear()}-`;
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`system_id:${prefix}`]);
  const last = await trx('family.children').where('system_id', 'like', `${prefix}%`).max('system_id as max').first();
  const seq = last?.max ? parseInt(String(last.max).split('-').pop()!, 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(6, '0')}`;
}

export class SyncService {
  constructor(private readonly db: Knex, private readonly pdfService: PDFService) {}

  async syncBatch(records: unknown[], user: JWTPayload, ip?: string | null): Promise<SyncResult[]> {
    const results: SyncResult[] = [];
    for (const raw of records) {
      results.push(await this.syncOne(raw, user, ip));
    }
    // Certificates are drawn after their transactions have committed.
    for (const r of results) {
      if (r.status === 'created' && r.certificate_id) {
        this.pdfService.generateCertificatePDF(r.certificate_id)
          .catch((err) => logger.error('Certificate PDF generation failed', { certificate: r.certificate_id, error: err.message }));
      }
    }
    return results;
  }

  private async syncOne(raw: unknown, user: JWTPayload, ip?: string | null): Promise<SyncResult> {
    const clientId = typeof (raw as any)?.client_id === 'string' ? (raw as any).client_id : null;
    const parsed = registrationSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { client_id: clientId, status: 'rejected', error: `${issue.path.join('.')}: ${issue.message}` };
    }
    const r = parsed.data;

    try {
      this.checkTimes(r);
      return await this.db.transaction(async (trx) => {
        // One registration processed once, even if two requests carry it at the same time.
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`sync:${r.client_id}`]);
        const prior = await trx('family.sync_receipts').where({ client_id: r.client_id }).first();
        if (prior) {
          return { ...prior.result, status: 'already_received' } as SyncResult;
        }
        return this.insertRegistration(trx, r, user, ip);
      });
    } catch (err) {
      if (err instanceof Rejected) return { client_id: r.client_id, status: 'rejected', error: err.message };
      throw err;
    }
  }

  /** Declaration rules, using the device's recording time (with its UTC offset). */
  private checkTimes(r: Registration) {
    const recorded = Date.parse(r.recorded_at);
    if (recorded > Date.now() + 10 * 60_000) {
      throw new Rejected("L'heure de l'appareil est en avance : corrigez l'horloge puis réessayez");
    }
    // The birth time is wall-clock time at the clinic; read it in the device's time zone.
    const birthUtc = Date.parse(`${r.child.birth_datetime.slice(0, 16)}:00Z`) - offsetMinutes(r.recorded_at) * 60_000;
    const hours = (recorded - birthUtc) / 3_600_000;
    if (hours < -1) throw new Rejected("La date et l'heure de naissance ne peuvent pas être dans le futur.");
    if (hours > 24) {
      throw new Rejected("La déclaration doit être effectuée dans les 24 heures suivant la naissance de l'enfant.");
    }
  }

  private async insertRegistration(trx: Knex.Transaction, r: Registration, user: JWTPayload, ip?: string | null) {
    const warnings: Record<string, unknown>[] = [];
    const flags: ReviewFlag[] = [];
    const fatherId = r.father_unknown ? null : await this.resolveParent(trx, r.father, 'father', user, warnings, flags);
    const motherId = r.mother_unknown ? null : await this.resolveParent(trx, r.mother, 'mother', user, warnings, flags);
    const clinicId = user.healthCenterId!;
    const now = new Date().toISOString();

    // Same child already registered for these parents on that day?
    const clash = await trx('family.children')
      .where((q) => (fatherId ? q.where('father_id', fatherId) : q.whereNull('father_id')))
      .andWhere((q) => (motherId ? q.where('mother_id', motherId) : q.whereNull('mother_id')))
      .whereRaw('lower(first_names) = lower(?) AND lower(last_name) = lower(?)', [r.child.first_names, r.child.last_name])
      .whereRaw('birth_datetime::date = ?::date', [r.child.birth_datetime.slice(0, 10)])
      .first('id');
    if (clash) {
      throw new Rejected('Un enfant avec les mêmes noms et prénoms est déjà enregistré pour ces parents à cette date');
    }

    // Decision 0001: only doctors and nurses validate; a maid's registration stays a draft.
    const validates = user.roleName === 'DOCTOR' || user.roleName === 'NURSE';
    const systemId = validates ? await nextSystemId(trx, clinicId) : null;
    const childId = uuidv4();
    await trx('family.children').insert({
      id: childId,
      system_id: systemId,
      first_names: capitalize(r.child.first_names),
      last_name: capitalize(r.child.last_name),
      post_names: capitalize(r.child.post_names ?? null),
      birth_datetime: r.child.birth_datetime,
      birth_place: r.child.birth_place ?? null,
      gender: r.child.gender ?? null,
      birth_type: r.child.birth_type,
      birth_order: r.child.birth_order,
      father_id: fatherId,
      mother_id: motherId,
      father_unknown: r.father_unknown,
      mother_unknown: r.mother_unknown,
      father_unknown_reason: r.father_unknown ? r.father_unknown_reason ?? null : null,
      mother_unknown_reason: r.mother_unknown ? r.mother_unknown_reason ?? null : null,
      created_by: user.userId,
      updated_by: user.userId,
      sync_status: 'SYNCED',
      local_id: r.client_id,
      created_at: now,
      updated_at: now,
    });
    await trx('family.births').insert({
      id: r.client_id,
      child_id: childId,
      health_center_id: clinicId,
      registered_by: user.userId,
      status: validates ? 'VALIDATED' : 'DRAFT',
      validated_by: validates ? user.userId : null,
      validated_at: validates ? now : null,
      recorded_at: r.recorded_at,
      // A draft keeps the full registration so a doctor or nurse can confirm it later.
      draft_data: validates ? null : JSON.stringify(r),
      created_at: now,
      updated_at: now,
    });
    // Questions for a doctor or nurse of this clinic (Doublons possibles screen).
    for (const f of flags) {
      await trx('family.parent_review_flags').insert({
        ...f, entered: f.entered ? JSON.stringify(f.entered) : null, birth_id: r.client_id, clinic_id: clinicId,
      });
    }
    await this.insertCare(trx, r, user.userId, clinicId, now);

    let certificateId: string | null = null;
    if (validates) {
      certificateId = uuidv4();
      await trx('family.birth_certificates').insert({
        id: certificateId, birth_id: r.client_id, issued_by: user.userId, issued_at: now,
        status: 'DRAFT', legal_status: 'PRE_REGISTRATION', created_at: now, updated_at: now,
      });
    }

    const result: SyncResult = {
      client_id: r.client_id,
      status: validates ? 'created' : 'saved_as_draft',
      birth_id: r.client_id,
      child_system_id: systemId,
      certificate_id: certificateId,
      warnings,
    };
    await trx('family.sync_receipts').insert({
      client_id: r.client_id, kind: 'birth', staff_id: user.userId, clinic_id: clinicId,
      recorded_at: r.recorded_at, offline: r.offline, result: JSON.stringify(result),
    });
    await trx('audit.events').insert({
      service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
      action: validates ? 'SYNC_BIRTH_VALIDATED' : 'SYNC_BIRTH_DRAFT', entity_type: 'birth', entity_id: r.client_id,
      clinic_id: clinicId, result: 'SUCCESS', ip_address: ip ?? null,
      new_values: JSON.stringify({ offline: r.offline, recorded_at: r.recorded_at, system_id: systemId, warnings }),
    });
    return result;
  }

  /** Existing parent, retried new parent, parent with a known national ID, or a new record. */
  private async resolveParent(
    trx: Knex.Transaction, ref: Registration['father'], role: 'father' | 'mother',
    user: JWTPayload, warnings: Record<string, unknown>[], flags: ReviewFlag[],
  ): Promise<string | null> {
    if (!ref) return null;
    if ('id' in ref) {
      const found = await trx('family.parents').where({ id: ref.id }).first('id');
      if (!found) throw new Rejected(`Parent introuvable (${role === 'father' ? 'père' : 'mère'})`);
      return ref.id;
    }
    const existing = await trx('family.parents').where({ id: ref.client_id }).first('id');
    if (existing) return existing.id;

    const data = Object.fromEntries(Object.entries(ref.data).map(([k, v]) => [k, v === '' ? null : v]));
    if (data.nin) {
      const byNin = await trx('family.parents').where({ nin: data.nin }).first('id');
      if (byNin) {
        warnings.push({ type: 'parent_linked_by_nin', role, parent_id: byNin.id });
        flags.push({ kind: 'NIN_LINK', role, parent_id: byNin.id, entered: data });
        return byNin.id;
      }
    }
    if (data.birth_date) {
      const similar = await trx('family.parents')
        .whereRaw('lower(last_name) = lower(?) AND lower(first_names) = lower(?)', [data.last_name, data.first_names])
        .where({ birth_date: data.birth_date })
        .pluck('id');
      if (similar.length) {
        warnings.push({ type: 'possible_duplicate_parent', role, candidates: similar });
        for (const candidate of similar) {
          flags.push({ kind: 'POSSIBLE_DUPLICATE', role, parent_id: ref.client_id, candidate_id: candidate });
        }
      }
    }
    const now = new Date().toISOString();
    await trx('family.parents').insert({
      ...data,
      id: ref.client_id,
      first_names: capitalize(data.first_names as string),
      last_name: capitalize(data.last_name as string),
      created_by: user.userId,
      updated_by: user.userId,
      sync_status: 'SYNCED',
      local_id: ref.client_id,
      created_at: now,
      updated_at: now,
    });
    return ref.client_id;
  }

  private async insertCare(trx: Knex.Transaction, r: Registration, userId: string, clinicId: string, now: string) {
    const c = r.clinical;
    if (c && Object.values(c).some((v) => v !== undefined)) {
      await trx('family.clinical_examinations').insert({
        id: uuidv4(), birth_id: r.client_id,
        apgar_1min: c.apgar_1min ?? null, apgar_5min: c.apgar_5min ?? null, apgar_notes: c.apgar_notes ?? null,
        physical_exam_done: c.physical_exam_done ?? false, physical_exam_datetime: c.exam_date ?? null,
        physical_exam_professional: c.exam_professional ?? null, physical_exam_notes: c.physical_exam_notes ?? null,
        blood_group: c.blood_group ?? null, blood_rhesus: c.blood_rhesus ?? null,
        blood_status: c.blood_group && c.blood_group !== 'UNKNOWN' ? 'DONE' : 'NOT_DONE',
        pulse_oximetry_done: c.pulse_oximetry_value !== undefined, pulse_oximetry_value: c.pulse_oximetry_value ?? null,
        pulse_oximetry_notes: c.pulse_oximetry_notes ?? null,
        created_by: userId, updated_by: userId, created_at: now, updated_at: now,
      });
    }
    const v = r.vaccines;
    if (!v) return;
    const vaccines = [
      { type: 'HEPATITIS_B', given: v.hepatitis_b_administered, at: v.hepatitis_b_date, batch: v.hepatitis_b_batch, reason: v.hepatitis_b_reason },
      { type: 'BCG', given: v.bcg_administered, at: v.bcg_date, batch: v.bcg_batch, reason: undefined },
    ];
    for (const x of vaccines.filter((x) => x.given !== undefined)) {
      await trx('family.vaccines').insert({
        id: uuidv4(), birth_id: r.client_id, vaccine_type: x.type, administered: !!x.given,
        administered_at: x.given ? x.at ?? null : null, health_center_id: clinicId, batch_number: x.batch ?? null,
        non_administration_reason: x.given ? null : x.reason ?? null, created_by: userId, created_at: now,
      });
    }
    const care = [
      { type: 'VITAMIN_K', given: v.vitamin_k_administered, at: v.vitamin_k_date, product: v.vitamin_k_product, notes: undefined },
      { type: 'OPHTHALMIC_OINTMENT', given: v.ophthalmic_administered, at: v.ophthalmic_date, product: undefined, notes: v.ophthalmic_notes },
    ];
    for (const x of care.filter((x) => x.given !== undefined)) {
      await trx('family.care').insert({
        id: uuidv4(), birth_id: r.client_id, care_type: x.type, administered: !!x.given,
        administered_at: x.given ? x.at ?? null : null, product: x.product ?? null, notes: x.notes ?? null,
        created_by: userId, created_at: now,
      });
    }
  }
}
