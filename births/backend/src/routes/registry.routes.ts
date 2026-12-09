import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { authMiddleware } from '../middleware/auth.middleware';
import { uuidParam } from '../middleware/params.middleware';
import { requireCivilRegistrar } from '../middleware/rbac.middleware';
import { RegistryService } from '../services/registry.service';
import { PDFService } from '../services/pdf.service';

/** Civil registrar: certificates of their area to validate legally (decision 0001, section 3). */
export function createRegistryRoutes(registry: RegistryService, pdfService: PDFService): Router {
  const router = Router();
  router.use(authMiddleware, requireCivilRegistrar);
  router.param('id', uuidParam('Acte'));

  router.get('/pending', async (req, res, next) => {
    try {
      res.json({ success: true, data: await registry.list(req.user!.territoryId!) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/validate', async (req, res, next) => {
    try {
      res.json({ success: true, data: await registry.validate(req.params.id, req.user!) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/refuse', async (req, res, next) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      res.json({ success: true, data: await registry.refuse(req.params.id, reason, req.user!) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/pdf', async (req, res, next) => {
    try {
      const cert = await registry.pdfPath(req.params.id, req.user!);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="acte_naissance_${cert.id}.pdf"`);
      const file = cert.pdf_path && path.resolve(process.cwd(), cert.pdf_path);
      if (file && fs.existsSync(file)) fs.createReadStream(file).pipe(res);
      else res.send(await pdfService.generateCertificatePDF(cert.id));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
