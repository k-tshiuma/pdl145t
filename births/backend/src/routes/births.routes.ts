import { Router } from 'express';
import { BirthsController } from '../controllers/births.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { uuidParam } from '../middleware/params.middleware';
import { requireClinicStaff, requirePermission } from '../middleware/rbac.middleware';

export function createBirthRoutes(controller: BirthsController): Router {
  const router = Router();

  router.use(authMiddleware, requireClinicStaff);
  router.param('id', uuidParam('Dossier de naissance'));

  router.post('/sync', requirePermission('births', 'draft'), controller.sync);
  router.post('/draft', requirePermission('births', 'draft'), controller.createDraft);
  router.get('/', requirePermission('births', 'read'), controller.list);
  // Before '/:id', so "drafts" is not read as an id. Doctors and nurses only.
  router.get('/drafts', requirePermission('births', 'confirm'), controller.listDrafts);
  router.post('/:id/draft/confirm', requirePermission('births', 'confirm'), controller.confirmDraft);
  router.post('/:id/draft/reject', requirePermission('births', 'confirm'), controller.rejectDraft);
  router.get('/:id', requirePermission('births', 'read'), controller.getById);
  router.put('/:id/draft', requirePermission('births', 'draft'), controller.updateDraft);
  router.post('/:id/confirm', requirePermission('births', 'confirm'), controller.confirm);
  router.get('/:id/certificate', requirePermission('births', 'read'), controller.getCertificate);
  router.get('/:id/certificate/pdf', requirePermission('certificates', 'download'), controller.downloadCertificatePDF);

  return router;
}
