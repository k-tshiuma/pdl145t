import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AuthenticationError } from '../utils/errors';
import { RoleName } from '../models';

/** The authenticated user, as the rest of Births sees it (built from the central token). */
export interface JWTPayload {
  userId: string;
  username: string;
  accountType: 'admin' | 'staff';
  roleName: RoleName;
  healthCenterId: string | null;
  territoryId: string | null;
  provinceId: string | null;
}

interface CentralClaims {
  sub: string;
  typ: 'admin' | 'staff';
  role: RoleName;
  username: string;
  clinic_id: string | null;
  area_id: string | null;
  province_id: string | null;
}

/**
 * Verifies an access token issued by the Administration service (RS256).
 * @throws AuthenticationError if the token is missing a valid signature or has expired.
 */
export function verifyAccessToken(token: string): JWTPayload {
  let claims: CentralClaims;
  try {
    claims = jwt.verify(token, config.jwt.publicKey, {
      algorithms: ['RS256'],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    }) as CentralClaims;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new AuthenticationError('Session expirée — veuillez vous reconnecter');
    }
    throw new AuthenticationError('Token invalide');
  }
  return {
    userId: claims.sub,
    username: claims.username,
    accountType: claims.typ,
    roleName: claims.role,
    healthCenterId: claims.clinic_id,
    territoryId: claims.area_id,
    provinceId: claims.province_id,
  };
}
