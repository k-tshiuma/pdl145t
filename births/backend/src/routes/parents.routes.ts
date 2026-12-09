import { Router } from 'express';
import { ParentsController } from '../controllers/parents.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { uuidParam } from '../middleware/params.middleware';
import { requireClinicStaff, requirePermission } from '../middleware/rbac.middleware';

export function createParentRoutes(controller: ParentsController): Router {
  const router = Router();

  router.use(authMiddleware, requireClinicStaff);
  router.param('id', uuidParam('Parent ou signalement'));

  router.get('/', requirePermission('parents', 'read'), controller.search);
  // Before '/:id'. Doctors and nurses review possible duplicates (not maids).
  router.get('/reviews', requirePermission('births', 'confirm'), controller.listReviews);
  router.post('/reviews/:id/resolve', requirePermission('births', 'confirm'), controller.resolveReview);
  router.post('/check-duplicate', requirePermission('parents', 'read'), controller.checkDuplicate);
  router.get('/:id', requirePermission('parents', 'read'), controller.getById);
  router.post('/', requirePermission('parents', 'create'), controller.create);
  router.put('/:id', requirePermission('parents', 'update'), controller.update);
  router.get('/:id/children', requirePermission('parents', 'read'), controller.getChildren);

  return router;
}
