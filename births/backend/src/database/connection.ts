import knex, { Knex } from 'knex';
import { types } from 'pg';
import { config } from '../config';
import { logger } from '../utils/logger';

// Keep the value shapes the API returned with SQLite:
// counts as numbers, dates as 'YYYY-MM-DD', local date-times as 'YYYY-MM-DDTHH:MM:SS'.
// (timestamptz stays a Date, which serialises to the same ISO 'Z' string as before.)
types.setTypeParser(types.builtins.INT8, (v: string) => parseInt(v, 10));
types.setTypeParser(types.builtins.NUMERIC, (v: string) => parseFloat(v));
types.setTypeParser(types.builtins.DATE, (v: string) => v);
types.setTypeParser(types.builtins.TIMESTAMP, (v: string) => v.replace(' ', 'T'));

let _db: Knex | null = null;

export function getDatabase(): Knex {
  if (_db) return _db;

  // The bcs_births role's search_path (family, clinics, personnel) resolves unqualified table names.
  _db = knex({
    client: 'pg',
    connection: config.db.url,
    pool: { min: 0, max: 10 },
  });

  logger.info('Connexion PostgreSQL configurée');
  return _db;
}

export async function closeDatabase(): Promise<void> {
  if (_db) {
    await _db.destroy();
    _db = null;
    logger.info('Connexion PostgreSQL fermée');
  }
}

export const db = new Proxy({} as Knex, {
  get(_target, prop) {
    return getDatabase()[prop as keyof Knex];
  },
});
