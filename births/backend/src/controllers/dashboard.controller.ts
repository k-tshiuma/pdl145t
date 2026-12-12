import { Request, Response, NextFunction } from 'express';
import { getDatabase } from '../database/connection';
import { RecordsService, periodSchema } from '../services/records.service';

export class DashboardController {
  /**
   * The four dashboard figures for the user's own clinic over a period (default: this month),
   * by date of birth — the same queries as the lists in /api/records, so a tile matches its list.
   */
  getStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = periodSchema.parse(req.query);
      const data = await new RecordsService(getDatabase()).counts(req.user!.healthCenterId!, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };
}
