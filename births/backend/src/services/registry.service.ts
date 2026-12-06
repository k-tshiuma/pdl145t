import { Knex } from 'knex';
import { JWTPayload } from '../auth/jwt.utils';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import { logger } from '../utils/logger';
import { PDFService } from './pdf.service';

/**
 * Legal validation by the civil registrar (decision 0001, section 3): only a CIVIL_REGISTRAR
 * sets a certificate to LEGALLY_VALIDATED, and only for births registered in clinics of the
 * territory or city they are assigned to. Validating assigns the act number and reissues the
 * PDF (the pre-registration copy stays on disk); refusing records the reason, and the
 * certificate stays a pre-registration.
 *
 * ⚠️ PROVISOIRE — act number format to be confirmed by the Interior and Justice ministries.
 */
export class RegistryService {
  constructor(private readonly db: Knex, private readonly pdfService: PDFService) {}

  /** Certificates of the registrar's area waiting for legal validation, oldest first. */
  async list(areaId: string) {
    const rows = await this.pending(this.db, areaId)
      .orderBy('bc.issued_at', 'asc')
      .select(
        'bc.id', 'bc.birth_id', 'bc.issued_at', 'bc.notes', 'c.system_id',
        'c.first_names', 'c.last_name', 'c.post_names', 'c.gender', 'c.birth_datetime', 'c.birth_place',
        'c.birth_type', 'c.birth_order', 'c.father_unknown', 'c.mother_unknown',
        'c.father_unknown_reason', 'c.mother_unknown_reason',
        'm.first_names as mother_first_names', 'm.last_name as mother_last_name', 'm.nin as mother_nin',
        'm.birth_date as mother_birth_date',
        'f.first_names as father_first_names', 'f.last_name as father_last_name', 'f.nin as father_nin',
        'f.birth_date as father_birth_date',
        'cl.name as clinic_name',
        's.first_name as issued_by_first', 's.last_name as issued_by_last', 's.category as issued_by_category',
      );
    return rows.map((r) => ({
      id: r.id,
      birth_id: r.birth_id,
      issued_at: r.issued_at,
      // Set when the clinic corrected an act this registrar (or another) had refused.
      history: r.notes ?? null,
      system_id: r.system_id,
      clinic: r.clinic_name,
      issued_by: { name: `${r.issued_by_first ?? ''} ${r.issued_by_last ?? ''}`.trim(), category: r.issued_by_category },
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
    }));
  }

  /** Validated births with a pre-registration certificate, not refused, in clinics of the area. */
  private pending(db: Knex | Knex.Transaction, areaId: string) {
    return db('family.birth_certificates as bc')
      .join('family.births as b', 'b.id', 'bc.birth_id')
      .join('family.children as c', 'c.id', 'b.child_id')
      .join('clinics.v_clinics as cl', 'cl.id', 'b.health_center_id')
      .leftJoin('family.parents as m', 'm.id', 'c.mother_id')
      .leftJoin('family.parents as f', 'f.id', 'c.father_id')
      .leftJoin('personnel.v_staff_directory as s', 's.id', 'bc.issued_by')
      .where({ 'cl.area_id': areaId, 'b.status': 'VALIDATED', 'bc.legal_status': 'PRE_REGISTRATION' })
      .whereNotIn('bc.status', ['REJECTED', 'CANCELLED'])
      .whereNull('bc.rejection_reason');
  }

  /** Locks the certificate; 404 outside the registrar's area, 409 once handled. */
  private async lock(trx: Knex.Transaction, certificateId: string, user: JWTPayload) {
    const cert = await trx('family.birth_certificates').where({ id: certificateId }).forUpdate().first();
    const place = cert && await trx('family.births as b').join('clinics.v_clinics as cl', 'cl.id', 'b.health_center_id')
      .join('clinics.v_geo as g', 'g.area_id', 'cl.area_id')
      .where('b.id', cert.birth_id)
      .first('b.status as birth_status', 'cl.id as clinic_id', 'cl.area_id', 'g.province_code');
    if (!cert || !place || place.area_id !== user.territoryId) throw new NotFoundError('Acte');
    if (cert.legal_status === 'LEGALLY_VALIDATED') {
      throw new ConflictError(`Cet acte a déjà été validé (N° ${cert.certificate_number})`);
    }
    if (cert.rejection_reason) throw new ConflictError("Cet acte a déjà été refusé par l'officier d'état civil");
    if (place.birth_status !== 'VALIDATED' || ['REJECTED', 'CANCELLED'].includes(cert.status)) {
      throw new ConflictError("Cet acte n'est plus en vigueur");
    }
    return { cert, place };
  }

  async validate(certificateId: string, user: JWTPayload) {
    const result = await this.db.transaction(async (trx) => {
      const { cert, place } = await this.lock(trx, certificateId, user);
      const number = await nextActNumber(trx, place.province_code, place.area_id);
      const now = new Date().toISOString();
      await trx('family.birth_certificates').where({ id: cert.id }).update({
        legal_status: 'LEGALLY_VALIDATED', status: 'CERTIFIED', certificate_number: number,
        validated_by: user.userId, validated_at: now, updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'CERTIFICATE_LEGALLY_VALIDATED', entity_type: 'birth_certificate', entity_id: cert.id,
        clinic_id: place.clinic_id, result: 'SUCCESS',
        old_values: JSON.stringify({ legal_status: cert.legal_status, pdf_path: cert.pdf_path }),
        new_values: JSON.stringify({ legal_status: 'LEGALLY_VALIDATED', certificate_number: number }),
      });
      return { certificate_id: cert.id, birth_id: cert.birth_id, certificate_number: number, validated_at: now };
    });
    // Reissued with the act number and the validation; the pre-registration file is kept.
    try {
      await this.pdfService.generateCertificatePDF(result.certificate_id);
    } catch (err) {
      logger.error('Validated certificate PDF generation failed', { certificate: result.certificate_id, error: (err as Error).message });
    }
    return result;
  }

  async refuse(certificateId: string, reason: string, user: JWTPayload) {
    if (!reason || reason.trim().length < 5) {
      throw new ValidationError('Indiquez la raison du refus (au moins 5 caractères)');
    }
    return this.db.transaction(async (trx) => {
      const { cert, place } = await this.lock(trx, certificateId, user);
      const now = new Date().toISOString();
      // validated_by/at stay for a validation; the clinic sees who refused and when.
      await trx('family.birth_certificates').where({ id: cert.id }).update({
        rejection_reason: reason.trim(), refused_by: user.userId, refused_at: now, updated_at: now,
      });
      await trx('audit.events').insert({
        service: 'births', actor_type: 'STAFF', actor_id: user.userId, actor_username: user.username,
        action: 'CERTIFICATE_REFUSED_BY_REGISTRAR', entity_type: 'birth_certificate', entity_id: cert.id,
        clinic_id: place.clinic_id, result: 'SUCCESS', new_values: JSON.stringify({ reason: reason.trim() }),
      });
      return { certificate_id: cert.id, refused: true };
    });
  }

  /** The certificate's current PDF path, for a registrar of its area (any legal status). */
  async pdfPath(certificateId: string, user: JWTPayload): Promise<{ id: string; pdf_path: string | null }> {
    const row = await this.db('family.birth_certificates as bc')
      .join('family.births as b', 'b.id', 'bc.birth_id')
      .join('clinics.v_clinics as cl', 'cl.id', 'b.health_center_id')
      .where('bc.id', certificateId)
      .first('bc.id', 'bc.pdf_path', 'cl.area_id');
    if (!row || row.area_id !== user.territoryId) throw new NotFoundError('Acte');
    return row;
  }
}

/**
 * Next act number <PROVINCE>-<AREA>-<year>-<seq>, e.g. KIN-KS01C1-2026-000001: one sequence per
 * territory or city and year, never reused; serialised per prefix.
 */
export async function nextActNumber(trx: Knex.Transaction, provinceCode: string, areaId: string): Promise<string> {
  const prefix = `${String(provinceCode).toUpperCase().slice(0, 3)}-${areaId.toUpperCase()}-${new Date().getFullYear()}-`;
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`act_number:${prefix}`]);
  const last = await trx('family.birth_certificates').where('certificate_number', 'like', `${prefix}%`)
    .max('certificate_number as max').first();
  const seq = last?.max ? parseInt(String(last.max).split('-').pop()!, 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(6, '0')}`;
}
