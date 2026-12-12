import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { uuidParam } from '../middleware/params.middleware';
import { requireClinicStaff, requirePermission } from '../middleware/rbac.middleware';
import { RECORD_KINDS, RecordKind, RecordsService, periodSchema } from '../services/records.service';
import { NotFoundError } from '../utils/errors';

/**
 * The clinic's records, read-only (doctors, nurses and maids of the clinic):
 *   GET /api/records/:kind?period=today|month|year|range&from=&to=&page=   (10 rows per page)
 *   GET /api/records/births/:id      child, parents, clinical data, certificate
 *   GET /api/records/parents/:id     parent and their children born at the clinic
 */
export function createRecordsRoutes(records: RecordsService): Router {
  const router = Router();
  router.use(authMiddleware, requireClinicStaff);
  router.param('id', uuidParam('Dossier'));

  router.get('/births/:id', requirePermission('births', 'read'), async (req, res, next) => {
    try {
      res.json({ success: true, data: await records.birth(req.params.id, req.user!.healthCenterId!) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/parents/:id', requirePermission('parents', 'read'), async (req, res, next) => {
    try {
      res.json({ success: true, data: await records.parent(req.params.id, req.user!.healthCenterId!) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:kind', requirePermission('births', 'read'), async (req, res, next) => {
    try {
      const kind = req.params.kind as RecordKind;
      if (!RECORD_KINDS.includes(kind)) throw new NotFoundError('Liste');
      const query = periodSchema.parse(req.query);
      res.json({ success: true, data: await records.list(kind, req.user!.healthCenterId!, query) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
