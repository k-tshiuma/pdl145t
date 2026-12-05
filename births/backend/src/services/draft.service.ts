import { Knex } from 'knex';
import { v4 as uuidv4 } from 'uuid';
import { JWTPayload } from '../auth/jwt.utils';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import { logger } from '../utils/logger';
import { PDFService } from './pdf.service';
import { nextSystemId } from './sync.service';

/**
 * Drafts registered by maids (decision 0001), waiting for a doctor or nurse of the same
 * clinic to confirm them — which issues the system ID and the certificate — or to reject
 * them with a reason. The registration itself (parents, child, care) was saved at sync.
 */
export class DraftService {
  constructor(private readonly db: Knex, private readonly pdfService: PDFService) {}

  /** Drafts of the clinic, oldest first, with what the reviewer needs to decide. */
  async list(clinicId: string) {
    const rows = await this.db('family.births as b')
      .join('family.children as c', 'c.id', 'b.child_id')
      .leftJoin('family.parents as m', 'm.id', 'c.mother_id')
      .leftJoin('family.parents as f', 'f.id', 'c.father_id')
      .leftJoin('personnel.v_staff_directory as s', 's.id', 'b.registered_by')
      .leftJoin('family.sync_receipts as r', 'r.client_id', 'b.id')
      .where({ 'b.health_center_id': clinicId, 'b.status': 'DRAFT' })
      .whereNotNull('b.draft_data')
      .orderBy('b.created_at', 'asc')
      .select(
        'b.id', 'b.created_at', 'b.recorded_at', 'b.draft_data', 'r.result as receipt',
        'c.first_names', 'c.last_name', 'c.post_names', 'c.gender', 'c.birth_datetime', 'c.birth_place',
        'c.birth_type', 'c.birth_order', 'c.father_unknown', 'c.mother_unknown',
        'c.father_unknown_reason', 'c.mother_unknown_reason',
        'm.first_names as mother_first_names', 'm.last_name as mother_last_name', 'm.nin as mother_nin',
        'm.birth_date as mother_birth_date',
        'f.first_names as father_first_names', 'f.last_name as father_last_name', 'f.nin as father_nin',
        'f.birth_date as father_birth_date',
        's.first_name as registered_by_first', 's.last_name as registered_by_last', 's.category as registered_by_category',
      );
    return rows.map((r) => ({
      id: r.id,
      created_at: r.created_at,
      recorded_at: r.recorded_at,
      registered_by: { name: `${r.registered_by_first ?? ''} ${r.registered_by_last ?? ''}`.trim(), category: r.registered_by_category },
      child: {
        first_names: r.first_names, last_name: r.last_name, post_names: r.post_names, gender: r.gender,
        birth_datetime: r.birth_datetime, birth_place: r.birth_place, birth_type: r.birth_type, birth_order: r.birth_order,
      },
      mother: r.mother_unknown
        ? { unknown: true, reason: r.mother_unknown_reason }
        : r.mother_last_name && { first_names: r.mother_first_names, last_name: r.mother_last_name, nin: r.mother_nin, birth_date: r.mother_birth_date },
      father: r.father_unknown
        ? { unknown: true, reason: r.father_unknown_reason }
        : r.father_last_name && { first_names: r.father_first_names, last_name: r.father_last_name, nin: r.father_nin, birth_date: r.father_birth_date },
      clinical: r.draft_data?.clinical ?? null,
      vaccines: r.draft_data?.vaccines ?? null,
      warnings: r.receipt?.warnings ?? [],
    }));
  }

  /** Locks the draft for this transaction; 404 outside the clinic, 409 if already handled. */
  private async lockDraft(trx: Knex.Transaction, birthId: string, user: JWTPayload) {
    const birth = await trx('family.births').where({ id: birthId }).forUpdate().first();
    if (!birth || birth.health_center_id !== user.healthCenterId || !birth.draft_data) {
      throw new NotFoundError('Brouillon');
    }
    if (birth.status !== 'DRAFT') {
      throw new ConflictError(`Ce brouillon a déjà été traité (${birth.status === 'VALIDATED' ? 'confirmé' : 'rejeté'})`);
    }
    return birth;
  }

  async confirm(birthId: string, user: JWTPayload) {
    const result = await this.db.transaction(async (trx) => {
      const birth = await this.lockDraft(trx, birthId, user);
      const child = await trx('family.children').where({ id: birth.child_id }).first();

      // The same child may have been registered meanwhile (another device, another staff member).
      const clash = await trx('family.children')
        .whereNot('id', child.id)
        .where((q) => (child.father_id ? q.where('father_id', child.father_id) : q.whereNull('father_id')))
        .andWhere((q) => (child.mother_id ? q.where('mother_id', child.mother_id) : q.whereNull('mother_id')))
        .whereRaw('lower(first_names) = lower(?) AND lower(last_name) = lower(?)', [child.first_names, child.last_name])
        .whereRaw('birth_datetime::date = ?::date', [String(child.birth_datetime).slice(0, 10)])
        .whereNotNull('system_id')
        .first('system_id');
      if (clash) {
        throw new ConflictError(`Cet enfant est déjà enregistré (${clash.system_id}) : rejetez ce brouillon`);
      }

      const now = new Date().toISOString();
      const systemId = await nextSystemId(trx, birth.health_center_id);
      await trx('family.children').where({ id: child.id }).update({ system_id: systemId, updated_by: user.userId, updated_at: now });
      await trx('family.births').where({ id: birthId }).update({
        status: 'VALIDATED', validated_by: user.userId, validated_at: now, updated_at: now,
      });
      const certificateId = uuidv4();
      await trx('family.birth_certificates').insert({
        id: certificateId, birth_id: birthId, issued_by: user.userId, issued_at: now,
        status: 'DRAFT', legal_status: 'PRE_REGISTRATION', created_at: now, updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'DRAFT_CONFIRMED', entity_type: 'birth', entity_id: birthId, clinic_id: birth.health_center_id,
        result: 'SUCCESS', new_values: JSON.stringify({ system_id: systemId, registered_by: birth.registered_by }),
      });
      return { birth_id: birthId, child_system_id: systemId, certificate_id: certificateId };
    });
    this.pdfService.generateCertificatePDF(result.certificate_id)
      .catch((err) => logger.error('Certificate PDF generation failed', { certificate: result.certificate_id, error: err.message }));
    return result;
  }

  async reject(birthId: string, reason: string, user: JWTPayload) {
    if (!reason || reason.trim().length < 5) {
      throw new ValidationError('Indiquez la raison du rejet (au moins 5 caractères)');
    }
    return this.db.transaction(async (trx) => {
      const birth = await this.lockDraft(trx, birthId, user);
      const now = new Date().toISOString();
      await trx('family.births').where({ id: birthId }).update({
        status: 'CANCELLED', cancellation_reason: reason.trim(), updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'DRAFT_REJECTED', entity_type: 'birth', entity_id: birthId, clinic_id: birth.health_center_id,
        result: 'SUCCESS', new_values: JSON.stringify({ reason: reason.trim(), registered_by: birth.registered_by }),
      });
      return { birth_id: birthId, status: 'CANCELLED' };
    });
  }
}
