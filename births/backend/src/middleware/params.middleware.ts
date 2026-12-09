import { RequestParamHandler } from 'express';
import { NotFoundError } from '../utils/errors';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Handler for router.param('id', ...): records are keyed by UUID, so any other :id cannot exist.
 * Answers 404 instead of letting PostgreSQL reject the value (which surfaced as a 500),
 * e.g. GET /api/births/stats.
 */
export function uuidParam(resource: string): RequestParamHandler {
  return (_req, _res, next, value) => next(UUID.test(String(value)) ? undefined : new NotFoundError(resource));
}
