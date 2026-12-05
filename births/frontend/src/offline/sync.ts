/**
 * Sends queued registrations to POST /api/births/sync and keeps the offline store's
 * counters up to date. Runs after unlock, when the connection returns, every minute,
 * and right after a registration is confirmed.
 */
import { create } from 'zustand';
import { useAuthStore } from '../stores/auth.store';
import { useConnectivityStore } from '../stores/connectivity.store';
import * as outbox from './outbox';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';
const BATCH = 20;

export interface SyncResult {
  client_id: string | null;
  status: 'created' | 'saved_as_draft' | 'already_received' | 'rejected';
  birth_id?: string;
  child_system_id?: string | null;
  certificate_id?: string | null;
  warnings?: { type: string; role?: string }[];
  error?: string;
  summary?: outbox.Summary;   // added on the device, for the Synchronisation page
}

interface OfflineState {
  key: CryptoKey | null;
  salt: string | null;
  username: string | null;
  pending: number;
  rejected: number;
  olderLocked: number;       // entries saved under a previous password
  syncing: boolean;
  lastSyncAt: string | null;
  authNeeded: boolean;       // the session expired: sign in again to send the queue
  results: Record<string, SyncResult>;
  setVault: (key: CryptoKey, salt: string, username: string) => void;
  lock: () => void;
}

export const useOfflineStore = create<OfflineState>()((set) => ({
  key: null, salt: null, username: null,
  pending: 0, rejected: 0, olderLocked: 0,
  syncing: false, lastSyncAt: null, authNeeded: false, results: {},
  setVault: (key, salt, username) => set({ key, salt, username, authNeeded: false }),
  lock: () => set({ key: null, salt: null, username: null, pending: 0, rejected: 0, olderLocked: 0, results: {} }),
}));

export async function refreshCounts() {
  const { username, salt } = useOfflineStore.getState();
  if (!username) return;
  const all = await outbox.entries(username);
  useOfflineStore.setState({
    pending: all.filter((e) => e.salt === salt && e.status === 'pending').length,
    rejected: all.filter((e) => e.salt === salt && e.status === 'rejected').length,
    olderLocked: all.filter((e) => e.salt !== salt).length,
  });
}

type Outcome = { ok: true; results: SyncResult[] } | { ok: false; reason: 'network' | 'auth' };

async function post(records: outbox.Registration[], retried = false): Promise<Outcome> {
  const token = useAuthStore.getState().accessToken;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/births/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ records }),
    });
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (res.status === 401 && !retried) {
    // Renew the access token with the refresh cookie, without leaving the page.
    try {
      const r = await fetch(`${BASE_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (r.ok) {
        useAuthStore.getState().setAccessToken((await r.json()).data.accessToken);
        return post(records, true);
      }
    } catch {
      return { ok: false, reason: 'network' };
    }
    return { ok: false, reason: 'auth' };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: 'auth' };
  if (!res.ok) return { ok: false, reason: 'network' };   // 5xx, proxy errors: try again later
  return { ok: true, results: (await res.json()).data.results };
}

let running: Promise<Record<string, SyncResult>> | null = null;

/**
 * Sends every due entry; returns the results received in this run, by client_id.
 * `force` ignores the retry delays: used when the connection comes back and when the
 * user presses "Synchroniser maintenant".
 */
export function flush(force = false): Promise<Record<string, SyncResult>> {
  if (!running) running = doFlush(force).finally(() => { running = null; });
  return running;
}

async function doFlush(force: boolean): Promise<Record<string, SyncResult>> {
  const { key, salt, username } = useOfflineStore.getState();
  const received: Record<string, SyncResult> = {};
  if (!key || !salt || !username) return received;
  useOfflineStore.setState({ syncing: true });
  try {
    const due = (await outbox.opened(username, key, salt))
      .filter((e) => e.status === 'pending' && (force || e.next_attempt_at <= Date.now()));
    for (let i = 0; i < due.length; i += BATCH) {
      const chunk = due.slice(i, i + BATCH);
      const outcome = await post(chunk.map((e) => e.registration));
      if (!outcome.ok) {
        if (outcome.reason === 'auth') {
          useOfflineStore.setState({ authNeeded: true });
        } else {
          useConnectivityStore.getState().setStatus(navigator.onLine ? 'degraded' : 'offline');
          for (const e of due.slice(i)) {
            const attempts = e.attempts + 1;
            await outbox.update({ ...e, attempts, next_attempt_at: Date.now() + Math.min(30 * 60_000, 30_000 * 2 ** (attempts - 1)) });
          }
        }
        break;
      }
      useConnectivityStore.getState().setStatus('online');
      useOfflineStore.setState({ authNeeded: false });
      outcome.results.forEach((result, n) => {
        received[chunk[n].client_id] = { ...result, summary: chunk[n].summary };
      });
      for (const e of chunk) {
        const result = received[e.client_id];
        if (result.status === 'rejected') {
          await outbox.update({ ...e, status: 'rejected', error: result.error ?? 'Refusé par le serveur' });
        } else {
          await outbox.remove(e.client_id);
        }
      }
      useOfflineStore.setState((s) => ({ results: { ...s.results, ...received }, lastSyncAt: new Date().toISOString() }));
    }
  } finally {
    useOfflineStore.setState({ syncing: false });
    await refreshCounts();
  }
  return received;
}

/** Puts a registration back in the queue for an immediate retry (after the user fixed the cause). */
export async function retry(entry: outbox.OutboxEntry) {
  await outbox.update({ ...entry, status: 'pending', error: null, attempts: 0, next_attempt_at: 0 });
  return flush(true);
}

let started = false;

/** Background sync: on reconnection, every minute, and when the tab becomes visible. */
export function startBackgroundSync() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => { void flush(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void flush(); });
  setInterval(() => { void flush(); }, 60_000);
}
