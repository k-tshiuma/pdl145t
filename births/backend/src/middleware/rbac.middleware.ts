import { Request, Response, NextFunction } from 'express';
import { RoleName, RolePermissions } from '../models';
import { hasPermission } from '../auth/permissions';
import { AuthorizationError, AuthenticationError, NotFoundError } from '../utils/errors';

/**
 * Births is used by clinic staff only: the token must belong to a staff account
 * with a current clinic assignment. Run after authMiddleware.
 */
export function requireClinicStaff(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new AuthenticationError());
  if (req.user.accountType !== 'staff' || !req.user.healthCenterId) {
    return next(new AuthorizationError('Accès réservé au personnel d\'un centre de santé'));
  }
  next();
}

/**
 * Legal validation is for civil registrars only, assigned to a territory or city (decision 0001).
 * Run after authMiddleware.
 */
export function requireCivilRegistrar(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new AuthenticationError());
  if (req.user.accountType !== 'staff' || req.user.roleName !== 'CIVIL_REGISTRAR' || !req.user.territoryId) {
    return next(new AuthorizationError("Accès réservé aux officiers d'état civil"));
  }
  next();
}

/**
 * Checks that the user's role allows `action` on `category` (see auth/permissions.ts).
 */
export function requirePermission<C extends keyof RolePermissions>(category: C, action: keyof RolePermissions[C] & string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new AuthenticationError());
    const { roleName } = req.user;
    if (!hasPermission(roleName as RoleName, category, action)) {
      return next(
        new AuthorizationError(
          `Accès refusé — le rôle "${roleName}" ne peut pas effectuer l'action "${action}" sur "${category}"`
        )
      );
    }
    next();
  };
}

/**
 * Throws NotFound when a record belongs to another clinic, so other clinics'
 * record IDs cannot be confirmed to exist.
 */
export function assertOwnClinic(req: Request, healthCenterId: string | null | undefined, entity: string): void {
  if (!healthCenterId || healthCenterId !== req.user?.healthCenterId) {
    throw new NotFoundError(entity);
  }
}
