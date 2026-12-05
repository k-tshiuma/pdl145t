/**
 * The device's queue of registrations waiting to reach the server (IndexedDB).
 * Each entry is encrypted with the vault key; only its id, owner, status and retry
 * timing are stored in clear.
 */
import { decrypt, encrypt, keyFor } from './vault';

export interface Registration {
  client_id: string;
  recorded_at: string;
  offline: boolean;
  [field: string]: unknown;
}

/** What the queue shows for an entry; part of the encrypted payload. */
export interface Summary {
  child: string;
  mother: string | null;
  birth: string;
}

export interface OutboxEntry {
  client_id: string;
  username: string;
  salt: string;              // vault salt the payload was encrypted with
  payload: string;           // encrypted { registration, summary }
  status: 'pending' | 'rejected';
  error: string | null;
  attempts: number;
  next_attempt_at: number;   // epoch ms
  created_at: string;
}

export interface OpenedEntry extends OutboxEntry {
  registration: Registration;
  summary: Summary;
}

const DB = 'bcs-offline';
const STORE = 'outbox';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'client_id' });
      store.createIndex('username', 'username');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function add(key: CryptoKey, salt: string, username: string, registration: Registration, summary: Summary) {
  const entry: OutboxEntry = {
    client_id: registration.client_id,
    username: username.toLowerCase(),
    salt,
    payload: await encrypt(key, { registration, summary }),
    status: 'pending',
    error: null,
    attempts: 0,
    next_attempt_at: 0,
    created_at: new Date().toISOString(),
  };
  await tx('readwrite', (s) => s.put(entry));
}

export async function entries(username: string): Promise<OutboxEntry[]> {
  const all = await tx<OutboxEntry[]>('readonly', (s) => s.index('username').getAll(username.toLowerCase()));
  return all.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Entries readable with `key` (same salt); others were saved under an older password. */
export async function opened(username: string, key: CryptoKey, salt: string): Promise<OpenedEntry[]> {
  const out: OpenedEntry[] = [];
  for (const e of await entries(username)) {
    if (e.salt !== salt) continue;
    const { registration, summary } = await decrypt<{ registration: Registration; summary: Summary }>(key, e.payload);
    out.push({ ...e, registration, summary });
  }
  return out;
}

export async function update(entry: OutboxEntry) {
  const { client_id, username, salt, payload, status, error, attempts, next_attempt_at, created_at } = entry;
  await tx('readwrite', (s) => s.put({ client_id, username, salt, payload, status, error, attempts, next_attempt_at, created_at }));
}

export async function remove(clientId: string) {
  await tx('readwrite', (s) => s.delete(clientId));
}

/**
 * Re-encrypts entries saved under an old password with the current key.
 * Returns how many were recovered; throws if the old password is wrong.
 */
export async function recover(username: string, oldPassword: string, key: CryptoKey, salt: string): Promise<number> {
  let recovered = 0;
  for (const e of await entries(username)) {
    if (e.salt === salt) continue;
    const oldKey = await keyFor(oldPassword, e.salt);
    const value = await decrypt(oldKey, e.payload);  // throws on a wrong password
    await update({ ...e, salt, payload: await encrypt(key, value) });
    recovered += 1;
  }
  return recovered;
}
