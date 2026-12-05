import { currentSalt, openOffline, openOnline, type UnlockError } from './vault';
import { flush, refreshCounts, startBackgroundSync, useOfflineStore } from './sync';

async function activate(key: CryptoKey, username: string) {
  useOfflineStore.getState().setVault(key, currentSalt(username)!, username.toLowerCase());
  startBackgroundSync();
  await refreshCounts();
  void flush();
}

/** After an online sign-in. */
export async function unlockOnline(username: string, password: string) {
  const { key } = await openOnline(username, password);
  await activate(key, username);
}

/** On a reload (possibly offline): checks the password on the device. */
export async function unlockOffline(username: string, password: string): Promise<UnlockError | null> {
  const key = await openOffline(username, password);
  if (!(key instanceof CryptoKey)) return key;
  await activate(key, username);
  return null;
}

/** Forgets the key; queued registrations stay on the device, encrypted, until the next sign-in. */
export function lockOffline() {
  useOfflineStore.getState().lock();
}
