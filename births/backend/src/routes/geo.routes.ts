import { Router } from 'express';
import { getDatabase } from '../database/connection';
import { authMiddleware } from '../middleware/auth.middleware';
import { requireClinicStaff } from '../middleware/rbac.middleware';

// Geography and clinics are owned by the Administration service; Births reads them
// through the clinics.v_* views. "Territories" here are areas: territories and cities.
export function createGeoRoutes(): Router {
  const router = Router();

  router.use(authMiddleware, requireClinicStaff);

  router.get('/provinces', async (_req, res, next) => {
    try {
      const provinces = await getDatabase()('v_geo')
        .distinct('province_id as id', 'province_name as name', 'province_code as code')
        .orderBy('name');
      res.json({ success: true, data: provinces });
    } catch (err) {
      next(err);
    }
  });

  router.get('/provinces/:id/territories', async (req, res, next) => {
    try {
      const areas = await getDatabase()('v_geo')
        .select('area_id as id', 'area_name as name', 'area_kind as kind', 'province_id')
        .where('province_id', req.params.id)
        .orderBy('area_name');
      res.json({ success: true, data: areas });
    } catch (err) {
      next(err);
    }
  });

  router.get('/territories/:id/communes', async (req, res, next) => {
    try {
      const communes = await getDatabase()('v_communes_sectors')
        .select('id', 'name', 'type', 'area_id as territory_id')
        .where('area_id', req.params.id)
        .orderBy('name');
      res.json({ success: true, data: communes });
    } catch (err) {
      next(err);
    }
  });

  router.get('/communes/:id/villages', async (req, res, next) => {
    try {
      const villages = await getDatabase()('v_villages_quarters')
        .where('commune_sector_id', req.params.id)
        .orderBy('name');
      res.json({ success: true, data: villages });
    } catch (err) {
      next(err);
    }
  });

  router.get('/health-centers', async (req, res, next) => {
    try {
      let qb = getDatabase()('v_clinics')
        .select('id', 'name', 'code', 'area_id as territory_id', 'area_name as territory_name',
                'province_id', 'province_name', 'address', 'phone')
        .where({ status: 'ACTIVE' });
      if (req.query.territory_id) {
        qb = qb.where('area_id', req.query.territory_id as string);
      }
      const centers = await qb.orderBy('name');
      res.json({ success: true, data: centers });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
