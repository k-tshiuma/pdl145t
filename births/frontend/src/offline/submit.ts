import type { ParentFormData } from '../types';
import * as outbox from './outbox';
import { flush, refreshCounts, useOfflineStore, type SyncResult } from './sync';

/** Local time with its UTC offset, e.g. 2026-12-06T09:30:00+01:00 (the server needs the offset). */
export function nowWithOffset(): string {
  const d = new Date();
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

/** A parent chosen from the search ({id}) or entered on the device ({client_id, data}). */
export function parentRef(id: string | null, data: ParentFormData | null, unknown: boolean) {
  if (unknown) return null;
  if (id) return { id };
  if (data) return { client_id: crypto.randomUUID(), data };
  return null;
}

/**
 * Saves the registration on the device first, then tries to send it at once.
 * Returns the server's result, or null if it stays queued (offline or server unreachable).
 * A rejection while the user is still on the form is removed from the queue: they fix it there.
 */
export async function submitRegistration(registration: outbox.Registration, summary: outbox.Summary): Promise<SyncResult | null> {
  const { key, salt, username } = useOfflineStore.getState();
  if (!key || !salt || !username) throw new Error('Session verrouillée — reconnectez-vous');
  await outbox.add(key, salt, username, registration, summary);
  await refreshCounts();
  const results = await flush();
  const result = results[registration.client_id] ?? null;
  if (result?.status === 'rejected') {
    await outbox.remove(registration.client_id);
    await refreshCounts();
  }
  return result;
}
