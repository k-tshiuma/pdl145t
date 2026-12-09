import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { uuidParam } from '../middleware/params.middleware';
import { requireClinicStaff, requirePermission } from '../middleware/rbac.middleware';
import { CorrectionService } from '../services/correction.service';

/** Acts refused by the civil registrar, corrected or cancelled by the clinic's doctors and nurses. */
export function createCertificateRoutes(corrections: CorrectionService): Router {
  const router = Router();
  router.use(authMiddleware, requireClinicStaff, requirePermission('births', 'confirm'));
  router.param('id', uuidParam('Acte'));

  router.get('/refused', async (req, res, next) => {
    try {
      res.json({ success: true, data: await corrections.listRefused(req.user!.healthCenterId!) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/resubmit', async (req, res, next) => {
    try {
      res.json({ success: true, data: await corrections.resubmit(req.params.id, req.body, req.user!) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/cancel', async (req, res, next) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      res.json({ success: true, data: await corrections.cancel(req.params.id, reason, req.user!) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
