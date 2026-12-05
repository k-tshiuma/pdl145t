import { Knex } from 'knex';
import { IAuditRepository, CreateAuditLogDTO } from '../interfaces/IAuditRepository';

export class PgAuditRepository implements IAuditRepository {
  constructor(private readonly db: Knex) {}

  /**
   * Appends an event to audit.events. The table is append-only and hash-chained by
   * the database; seq, prev_hash and hash are filled in by its trigger.
   */
  async create(data: CreateAuditLogDTO): Promise<void> {
    await this.db('audit.events').insert({
      service: 'births',
      actor_type: data.user_id ? 'STAFF' : 'ANONYMOUS',
      actor_id: data.user_id ?? null,
      actor_username: data.username ?? null,
      action: data.action,
      entity_type: data.entity_type ?? null,
      entity_id: data.entity_id ?? null,
      clinic_id: data.health_center_id ?? null,
      result: data.result ?? 'SUCCESS',
      error_message: data.error_message ?? null,
      ip_address: data.ip_address ?? null,
      user_agent: data.user_agent ?? null,
      request_id: data.request_id ?? null,
      old_values: data.old_values ? JSON.stringify(data.old_values) : null,
      new_values: data.new_values ? JSON.stringify(data.new_values) : null,
    });
  }
}
