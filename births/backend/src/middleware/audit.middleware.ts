import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../database/connection';
import { PgAuditRepository } from '../repositories/postgres/PgAuditRepository';
import { logger } from '../utils/logger';

/**
 * Automatic audit of mutating requests (POST, PUT, PATCH, DELETE).
 *
 * The event is written when the response finishes, so the authenticated user
 * (set later by authMiddleware) and the outcome are known.
 */
export function auditMiddleware(req: Request, res: Response, next: NextFunction): void {
  req.requestId = uuidv4();

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      new PgAuditRepository(getDatabase()).create({
        user_id: req.user?.userId ?? null,
        username: req.user?.username ?? null,
        action: `${req.method} ${req.baseUrl}${req.path}`,
        entity_type: extractEntityType(`${req.baseUrl}${req.path}`),
        ip_address: req.ip ?? req.socket?.remoteAddress ?? null,
        user_agent: req.headers['user-agent'] ?? null,
        request_id: req.requestId,
        health_center_id: req.user?.healthCenterId ?? null,
        result: res.statusCode < 400 ? 'SUCCESS' : 'FAILURE',
        error_message: res.statusCode < 400 ? null : `HTTP ${res.statusCode}`,
      }).catch((err: Error) => {
        logger.warn('Échec de journalisation audit (non bloquant)', { error: err.message });
      });
    });
  }

  next();
}

/**
 * Dérive le type d'entité depuis le chemin de l'URL.
 */
function extractEntityType(path: string): string | null {
  const segments = path.split('/').filter(Boolean);
  const entityMap: Record<string, string> = {
    parents: 'parent',
    children: 'child',
    births: 'birth',
    clinical: 'clinical_examination',
    vaccines: 'vaccine',
    care: 'care',
    certificates: 'birth_certificate',
  };

  for (const seg of segments) {
    if (entityMap[seg]) return entityMap[seg];
  }
  return null;
}
