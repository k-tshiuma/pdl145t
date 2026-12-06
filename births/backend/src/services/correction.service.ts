import { Knex } from 'knex';
import { z } from 'zod';
import { JWTPayload } from '../auth/jwt.utils';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import { logger } from '../utils/logger';
import { PDFService } from './pdf.service';

const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/;
const NAME = /^[A-Za-zÀ-ÿ\s'-]+$/;
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);
const name = (label: string) => z.string().trim().min(2, `${label} requis`).regex(NAME, `${label} : lettres uniquement`);

/** What the clinic may correct: the child's details and the identity on the parents' records. */
const parentFix = z.object({
  first_names: name('Prénom(s)'),
  last_name: name('Nom'),
  post_names: z.preprocess(blank, z.string().trim().regex(NAME).nullable().optional()),
  nin: z.preprocess(blank, z.string().regex(/^\d{9}$/, 'NIN doit être composé de 9 chiffres').nullable().optional()),
  birth_date: z.preprocess(blank, z.string().regex(DATE, 'Date invalide').nullable().optional()),
});

export const correctionSchema = z.object({
  child: z.object({
    first_names: name('Prénom(s)'),
    last_name: name('Nom'),
    post_names: z.preprocess(blank, z.string().trim().regex(NAME).nullable().optional()),
    birth_datetime: z.string().regex(DATE, 'Date de naissance invalide'),
    birth_place: z.preprocess(blank, z.string().max(200).nullable().optional()),
    gender: z.preprocess(blank, z.enum(['M', 'F', 'INDETERMINE']).nullable().optional()),
    birth_type: z.enum(['SINGLE', 'TWIN', 'TRIPLET', 'OTHER']),
    birth_order: z.coerce.number().int().positive(),
  }),
  mother: parentFix.optional(),
  father: parentFix.optional(),
});
export type Correction = z.infer<typeof correctionSchema>;

const PARENT_FIELDS = ['first_names', 'last_name', 'post_names', 'nin', 'birth_date'] as const;
const CHILD_FIELDS = ['first_names', 'last_name', 'post_names', 'birth_datetime', 'birth_place', 'gender', 'birth_type', 'birth_order'] as const;

/**
 * Certificates refused by the civil registrar (registry.service.ts), back at the clinic that
 * registered the birth: a doctor or nurse corrects the details and sends the act back to the
 * registrar, or cancels it (registered by mistake or twice). Parentage itself (a parent
 * unknown or another person) is not changed here: cancel and register again.
 */
export class CorrectionService {
  constructor(private readonly db: Knex, private readonly pdfService: PDFService) {}

  /** Refused acts of the clinic, with the registrar's reason, who and when. */
  async listRefused(clinicId: string) {
    const rows = await this.db('family.birth_certificates as bc')
      .join('family.births as b', 'b.id', 'bc.birth_id')
      .join('family.children as c', 'c.id', 'b.child_id')
      .leftJoin('family.parents as m', 'm.id', 'c.mother_id')
      .leftJoin('family.parents as f', 'f.id', 'c.father_id')
      .leftJoin('personnel.v_staff_directory as s', 's.id', 'bc.refused_by')
      .where({ 'b.health_center_id': clinicId, 'b.status': 'VALIDATED', 'bc.legal_status': 'PRE_REGISTRATION' })
      .whereNotNull('bc.rejection_reason')
      .whereNotIn('bc.status', ['REJECTED', 'CANCELLED'])
      .orderBy('bc.updated_at', 'asc')
      .select(
        'bc.id', 'bc.birth_id', 'bc.rejection_reason', 'bc.refused_at', 's.first_name as refused_by_first',
        's.last_name as refused_by_last', 'c.system_id', 'c.father_unknown', 'c.mother_unknown',
        ...CHILD_FIELDS.map((k) => `c.${k}`),
        'm.id as mother_id', ...PARENT_FIELDS.map((k) => `m.${k} as mother_${k}`),
        'f.id as father_id', ...PARENT_FIELDS.map((k) => `f.${k} as father_${k}`),
        this.db.raw('(SELECT count(*) FROM family.children o WHERE o.mother_id = c.mother_id AND o.id <> c.id)::int AS mother_other_children'),
        this.db.raw('(SELECT count(*) FROM family.children o WHERE o.father_id = c.father_id AND o.id <> c.id)::int AS father_other_children'),
      );
    const parent = (r: any, role: 'mother' | 'father') => (r[`${role}_unknown`] || !r[`${role}_id`] ? null : {
      id: r[`${role}_id`],
      ...Object.fromEntries(PARENT_FIELDS.map((k) => [k, r[`${role}_${k}`] ?? null])),
      other_children: r[`${role}_other_children`],
    });
    return rows.map((r) => ({
      id: r.id,
      birth_id: r.birth_id,
      system_id: r.system_id,
      reason: r.rejection_reason,
      refused_by: `${r.refused_by_first ?? ''} ${r.refused_by_last ?? ''}`.trim() || null,
      refused_at: r.refused_at,
      child: Object.fromEntries(CHILD_FIELDS.map((k) => [k, r[k] ?? null])),
      mother: parent(r, 'mother'),
      father: parent(r, 'father'),
      mother_unknown: r.mother_unknown,
      father_unknown: r.father_unknown,
    }));
  }

  /** Locks a refused certificate of the user's clinic; 404 elsewhere, 409 once handled. */
  private async lockRefused(trx: Knex.Transaction, certificateId: string, user: JWTPayload) {
    const cert = await trx('family.birth_certificates').where({ id: certificateId }).forUpdate().first();
    const birth = cert && await trx('family.births').where({ id: cert.birth_id }).first();
    if (!cert || !birth || birth.health_center_id !== user.healthCenterId) throw new NotFoundError('Acte');
    if (!cert.rejection_reason || cert.legal_status !== 'PRE_REGISTRATION'
        || ['REJECTED', 'CANCELLED'].includes(cert.status) || birth.status !== 'VALIDATED') {
      throw new ConflictError("Cet acte n'est pas (ou plus) refusé par l'officier d'état civil");
    }
    return { cert, birth };
  }

  /** Applies the corrections and sends the act back to the registrar. */
  async resubmit(certificateId: string, body: unknown, user: JWTPayload) {
    const parsed = correctionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(' ; '));
    }
    const fix = parsed.data;
    const result = await this.db.transaction(async (trx) => {
      const { cert, birth } = await this.lockRefused(trx, certificateId, user);
      const child = await trx('family.children').where({ id: birth.child_id }).first();
      const now = new Date().toISOString();
      const changes: Record<string, { old: Record<string, unknown>; new: Record<string, unknown> }> = {};

      const diff = (row: any, next: Record<string, unknown>, fields: readonly string[]) => {
        const old: Record<string, unknown> = {};
        const upd: Record<string, unknown> = {};
        for (const k of fields) {
          if (!(k in next)) continue;
          const before = row[k] instanceof Date ? row[k].toISOString() : row[k];
          const after = next[k] ?? null;
          // The birth time is compared to the minute ('2026-12-06T08:00:00' from the database, '…T08:00' from the form).
          const same = k === 'birth_datetime'
            ? String(before ?? '').slice(0, 16) === String(after ?? '').slice(0, 16)
            : String(before ?? '') === String(after ?? '');
          if (!same) { old[k] = before ?? null; upd[k] = after; }
        }
        return { old, upd };
      };

      const c = diff(child, fix.child, CHILD_FIELDS);
      if (Object.keys(c.upd).length) {
        await trx('family.children').where({ id: child.id }).update({ ...c.upd, updated_by: user.userId, updated_at: now });
        changes.child = { old: c.old, new: c.upd };
      }
      for (const role of ['mother', 'father'] as const) {
        const next = fix[role];
        const parentId = role === 'mother' ? child.mother_id : child.father_id;
        if (!next) continue;
        if (!parentId) throw new ValidationError(`Aucune fiche ${role === 'mother' ? 'de la mère' : 'du père'} à corriger`);
        const row = await trx('family.parents').where({ id: parentId }).first();
        const p = diff(row, next, PARENT_FIELDS);
        if (!Object.keys(p.upd).length) continue;
        if (p.upd.nin) {
          const taken = await trx('family.parents').where({ nin: p.upd.nin }).whereNot({ id: parentId }).first('id');
          if (taken) throw new ConflictError(`Le NIN ${p.upd.nin} appartient déjà à une autre personne enregistrée`);
        }
        await trx('family.parents').where({ id: parentId }).update({ ...p.upd, updated_by: user.userId, updated_at: now });
        changes[role] = { old: p.old, new: p.upd };
      }

      // Back in the registrar's list; the refusal stays in the notes (and the audit log).
      const history = `Refus précédent (${now.slice(0, 10)}) : ${cert.rejection_reason}`;
      await trx('family.birth_certificates').where({ id: cert.id }).update({
        rejection_reason: null, refused_by: null, refused_at: null,
        notes: cert.notes ? `${cert.notes}\n${history}` : history, updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'CERTIFICATE_CORRECTED_RESUBMITTED', entity_type: 'birth_certificate', entity_id: cert.id,
        clinic_id: birth.health_center_id, result: 'SUCCESS',
        old_values: JSON.stringify({ rejection_reason: cert.rejection_reason, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.old])) }),
        new_values: JSON.stringify(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.new]))),
      });
      return { certificate_id: cert.id, birth_id: birth.id, corrected: Object.keys(changes) };
    });
    // A new pre-registration copy with the corrected details (the previous files stay).
    try {
      await this.pdfService.generateCertificatePDF(result.certificate_id);
    } catch (err) {
      logger.error('Corrected certificate PDF generation failed', { certificate: result.certificate_id, error: (err as Error).message });
    }
    return result;
  }

  /** Cancels a refused act (registered by mistake or twice): the birth and its certificate. */
  async cancel(certificateId: string, reason: string, user: JWTPayload) {
    if (!reason || reason.trim().length < 5) {
      throw new ValidationError("Indiquez la raison de l'annulation (au moins 5 caractères)");
    }
    return this.db.transaction(async (trx) => {
      const { cert, birth } = await this.lockRefused(trx, certificateId, user);
      const now = new Date().toISOString();
      await trx('family.birth_certificates').where({ id: cert.id }).update({ status: 'CANCELLED', updated_at: now });
      await trx('family.births').where({ id: birth.id }).update({
        status: 'CANCELLED', cancellation_reason: reason.trim(), updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'CERTIFICATE_CANCELLED_AFTER_REFUSAL', entity_type: 'birth_certificate', entity_id: cert.id,
        clinic_id: birth.health_center_id, result: 'SUCCESS',
        new_values: JSON.stringify({ reason: reason.trim(), registrar_reason: cert.rejection_reason }),
      });
      return { certificate_id: cert.id, birth_id: birth.id, status: 'CANCELLED' };
    });
  }
}
