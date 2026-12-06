import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getDatabase } from '../database/connection';
import { logger } from '../utils/logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public certificate verification (no sign-in): what the QR code on a certificate opens.
 *
 * Returns only what is needed to compare with the paper document — the child's names, sex,
 * date of birth, system ID, the certificate number and status, and the clinic. Parents'
 * names, national IDs and addresses are never returned. Certificate IDs are random UUIDs,
 * lookups are rate-limited per address, and every lookup is audited.
 */
export function createPublicRoutes(): Router {
  const router = Router();

  router.use(rateLimit({
    windowMs: 60_000,
    max: Number(process.env.VERIFY_RATE_LIMIT || 30),
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Trop de vérifications. Réessayez dans une minute.' } },
  }));

  router.get('/certificates/:id', async (req, res, next) => {
    try {
      const id = req.params.id;
      const db = getDatabase();
      const row = UUID.test(id) ? await db('family.birth_certificates as bc')
        .join('family.births as b', 'b.id', 'bc.birth_id')
        .join('family.children as c', 'c.id', 'b.child_id')
        .leftJoin('clinics.v_clinics as cl', 'cl.id', 'b.health_center_id')
        .where('bc.id', id)
        .first(
          'bc.id', 'bc.certificate_number', 'bc.status', 'bc.legal_status', 'bc.issued_at',
          'bc.validated_at', 'bc.rejection_reason',
          'b.status as birth_status', 'c.first_names', 'c.last_name', 'c.post_names', 'c.gender',
          'c.birth_datetime', 'c.system_id', 'cl.name as clinic_name', 'cl.area_name', 'cl.area_kind', 'cl.province_name',
        ) : null;

      // Every lookup is recorded, found or not (repeated misses can reveal someone guessing).
      db('audit.events').insert({
        service: 'births', actor_type: 'ANONYMOUS', action: 'CERTIFICATE_VERIFIED', entity_type: 'birth_certificate',
        entity_id: UUID.test(id) ? id : null, result: row ? 'SUCCESS' : 'FAILURE',
        error_message: row ? null : 'not found', ip_address: req.ip ?? null,
        user_agent: req.headers['user-agent'] ?? null,
      }).catch((err: Error) => logger.warn('Audit of a certificate verification failed', { error: err.message }));

      if (!row) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Aucun acte ne correspond à ce code.' } });
        return;
      }
      const revoked = row.birth_status !== 'VALIDATED' || ['REJECTED', 'CANCELLED'].includes(row.status);
      const location = !row.area_name ? null
        : row.area_name === row.province_name ? row.province_name
        : `${row.area_kind === 'CITY' ? 'Ville' : 'Territoire'} de ${row.area_name}, ${row.province_name}`;
      res.json({
        success: true,
        data: {
          verdict: revoked ? 'revoked' : 'valid',
          certificate: {
            id: row.id, number: row.certificate_number, status: row.status,
            // A registrar's refusal is shown as such; its reason stays private.
            legal_status: row.legal_status === 'PRE_REGISTRATION' && row.rejection_reason ? 'REFUSED' : row.legal_status,
            issued_at: row.issued_at,
            validated_at: row.legal_status === 'LEGALLY_VALIDATED' ? row.validated_at : null,
          },
          child: {
            first_names: row.first_names, last_name: row.last_name, post_names: row.post_names,
            gender: row.gender, birth_date: String(row.birth_datetime).slice(0, 10), system_id: row.system_id,
          },
          clinic: { name: row.clinic_name, location },
          checked_at: new Date().toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
