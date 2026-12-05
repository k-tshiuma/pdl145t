export interface CreateAuditLogDTO {
  user_id?: string | null;
  username?: string | null;
  action: string;
  entity_type?: string | null;
  entity_id?: string | null;
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
  ip_address?: string | null;
  user_agent?: string | null;
  request_id?: string | null;
  health_center_id?: string | null;
  result?: 'SUCCESS' | 'FAILURE' | 'PARTIAL';
  error_message?: string | null;
}

/**
 * Writes to the shared, append-only audit.events table. Births can insert but not
 * read events (reading is done through the Administration service).
 */
export interface IAuditRepository {
  create(data: CreateAuditLogDTO): Promise<void>;
}
