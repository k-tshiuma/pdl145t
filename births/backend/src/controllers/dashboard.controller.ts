import { Request, Response, NextFunction } from 'express';
import { getDatabase } from '../database/connection';
import { startOfMonth, endOfMonth } from 'date-fns';

export class DashboardController {
  /** This month's figures for the user's own clinic. */
  async getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDatabase();
      const clinicId = req.user!.healthCenterId!;

      const now = new Date();
      const start = startOfMonth(now).toISOString();
      const end = endOfMonth(now).toISOString();
      const monthBirths = () => db('births as b')
        .where('b.health_center_id', clinicId)
        .andWhere('b.created_at', '>=', start)
        .andWhere('b.created_at', '<=', end);

      // 1. Naissances ce mois
      const births = await monthBirths().count('* as count').first();

      // 2. Parents (pères et mères) liés aux naissances du mois
      const parents = await db
        .countDistinct('parent_id as count')
        .from(
          monthBirths().join('children as c', 'b.child_id', 'c.id').whereNotNull('c.father_id').select('c.father_id as parent_id')
            .union(monthBirths().join('children as c', 'b.child_id', 'c.id').whereNotNull('c.mother_id').select('c.mother_id as parent_id'))
            .as('unique_parents')
        )
        .first();

      // 3. Actes générés (PENDING_VALIDATION, or CERTIFIED once validated by the civil registrar)
      //    et 4. en attente (DRAFT)
      const certificates = (statuses: string[]) => monthBirths()
        .join('birth_certificates as bc', 'bc.birth_id', 'b.id')
        .whereIn('bc.status', statuses)
        .count('* as count')
        .first();
      const generated = await certificates(['PENDING_VALIDATION', 'CERTIFIED']);
      const draft = await certificates(['DRAFT']);

      res.json({
        success: true,
        data: {
          birthsThisMonth: Number(births?.count ?? 0),
          parentsRegistered: Number(parents?.count ?? 0),
          certificatesGenerated: Number(generated?.count ?? 0),
          certificatesDraft: Number(draft?.count ?? 0),
        },
      });
    } catch (err) {
      next(err);
    }
  }
}
