/**
 * Encryption for registrations kept on the device (Phase 7).
 *
 * The key is derived from the user's password (PBKDF2-SHA256, 310 000 rounds) and lives
 * only in memory: a lost or stolen device holds nothing readable. Per user, localStorage
 * keeps the salt, a small encrypted check value (to verify a password offline) and the
 * time of the last online sign-in, which bounds offline work (OFFLINE_DAYS).
 */
const ITERATIONS = 310_000;
const CHECK = 'bcs-vault-check';
export const OFFLINE_DAYS = 3;

interface VaultMeta {
  salt: string;        // base64
  check: string;       // base64(iv | ciphertext of CHECK)
  lastOnline: string;  // ISO time of the last online sign-in
}

const metaKey = (username: string) => `bcs-vault:${username.toLowerCase()}`;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function readMeta(username: string): VaultMeta | null {
  try {
    return JSON.parse(localStorage.getItem(metaKey(username)) ?? 'null');
  } catch {
    return null;
  }
}

async function derive(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations: ITERATIONS },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function encrypt(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
    new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv);
  out.set(data, iv.length);
  return b64(out);
}

export async function decrypt<T>(key: CryptoKey, blob: string): Promise<T> {
  const bytes = unb64(blob);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function matches(key: CryptoKey, meta: VaultMeta) {
  try {
    return (await decrypt<string>(key, meta.check)) === CHECK;
  } catch {
    return false;
  }
}

/**
 * After an online sign-in: returns the key, creating the vault on first use.
 * `previousKeyLost` is true when the vault was made with another password (e.g. after an
 * administrator reset it); records saved under the old password then need it to be read.
 */
export async function openOnline(username: string, password: string): Promise<{ key: CryptoKey; previousKeyLost: boolean }> {
  const meta = readMeta(username);
  if (meta) {
    const key = await derive(password, unb64(meta.salt));
    if (await matches(key, meta)) {
      localStorage.setItem(metaKey(username), JSON.stringify({ ...meta, lastOnline: new Date().toISOString() }));
      return { key, previousKeyLost: false };
    }
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(password, salt);
  const fresh: VaultMeta = { salt: b64(salt), check: await encrypt(key, CHECK), lastOnline: new Date().toISOString() };
  localStorage.setItem(metaKey(username), JSON.stringify(fresh));
  return { key, previousKeyLost: !!meta };
}

export type UnlockError = 'no-vault' | 'wrong-password' | 'expired';

/** Offline unlock: checks the password locally, within OFFLINE_DAYS of the last online sign-in. */
export async function openOffline(username: string, password: string): Promise<CryptoKey | UnlockError> {
  const meta = readMeta(username);
  if (!meta) return 'no-vault';
  const key = await derive(password, unb64(meta.salt));
  if (!(await matches(key, meta))) return 'wrong-password';
  if (Date.now() - Date.parse(meta.lastOnline) > OFFLINE_DAYS * 86_400_000) return 'expired';
  return key;
}

/** Key for a password and salt used before (recovers records saved under an old password). */
export async function keyFor(password: string, salt: string): Promise<CryptoKey> {
  return derive(password, unb64(salt));
}

export function currentSalt(username: string): string | null {
  return readMeta(username)?.salt ?? null;
}
