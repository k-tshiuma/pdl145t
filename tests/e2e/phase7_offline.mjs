// Phase 7 browser check: register a birth with no connection, reload while offline and
// unlock with the password, then reconnect and watch the registration reach the server.
//
// Prerequisites: login service :3003 and Births API :3001 running; the Births production
// build served by `npx vite preview --port 4173` in births/frontend (the service worker
// only runs in production builds; http://localhost counts as a secure context).
// Run from the repository root:  node tests/e2e/phase7_offline.mjs
// Against the local test server (needs a nurse agent.test at a Kinshasa clinic):
//   BIRTHS_URL=https://births.bcs.localhost:9443 node tests/e2e/phase7_offline.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const BASE = process.env.BIRTHS_URL ?? 'http://localhost:4173';
const SHOTS = resolve(ROOT, '.run-logs/shots');
mkdirSync(SHOTS, { recursive: true });

const letters = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const childFirst = `Hors${letters(5)}`;
const motherLast = `Ligne${letters(5)}`;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};
const localDateTime = (hoursAgo) => {
  const d = new Date(Date.now() - hoursAgo * 3_600_000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const next = () => page.getByRole('button', { name: /^Suivant$/ }).click();

try {
  // ── Online sign-in; the service worker takes control ──────────────────────────
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder('ex: agent.test').fill('agent.test');
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.getByText('Tableau De Bord').waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  check('signed in online; service worker installed', true);

  // ── Offline registration through the real forms ───────────────────────────────
  await context.setOffline(true);
  await page.getByRole('button', { name: /Nouvel enregistrement/ }).click();
  check('search disabled offline, with an explanation',
        await page.getByText(/Hors ligne : la recherche/).isVisible());
  await page.getByRole('button', { name: 'Continuer sans recherche' }).click();
  await page.getByRole('button', { name: 'Père inconnu' }).click();
  await page.getByLabel('Prénom(s)').fill('Neema');
  await page.getByLabel('Nom', { exact: true }).fill(motherLast);
  await page.getByLabel('Date de naissance').fill('1996-05-14');
  await next();
  await page.getByLabel('Prénom(s)').fill(childFirst);
  await page.getByLabel('Nom', { exact: true }).fill(motherLast);
  await page.getByText('Féminin', { exact: true }).click();
  await page.getByLabel('Date et heure de naissance').fill(localDateTime(3));
  await page.getByText('Unique', { exact: true }).click();
  await next();
  await next();  // clinical exam
  await next();  // vaccines and care
  await page.getByRole('button', { name: "Valider l'enregistrement" }).click();
  await page.getByTestId('outcome-queued').waitFor({ timeout: 15000 });
  check('confirmed offline → "Enregistré sur cet appareil"', true);
  check('sync indicator shows 1 waiting', (await page.getByTestId('sync-indicator').innerText()).includes('1'));
  await page.screenshot({ path: resolve(SHOTS, 'phase7-offline-saved.png') });

  const stored = await page.evaluate(() => new Promise((ok, ko) => {
    const req = indexedDB.open('bcs-offline');
    req.onsuccess = () => {
      const all = req.result.transaction('outbox').objectStore('outbox').getAll();
      all.onsuccess = () => ok(all.result);
      all.onerror = () => ko(all.error);
    };
  }));
  const raw = JSON.stringify(stored);
  check('one entry in the device queue', stored.length === 1, `${stored.length}`);
  check('names are not stored in clear', !raw.includes(childFirst) && !raw.includes(motherLast));

  // ── Reload while offline: app opens, asks for the password ────────────────────
  await page.reload();
  await page.getByRole('heading', { name: 'Déverrouiller' }).waitFor({ timeout: 15000 });
  check('offline reload → app shell served, unlock screen shown', true);
  await page.getByLabel('Mot de passe').fill('wrong-password');
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  await page.getByText(/Mot de passe incorrect/).waitFor();
  check('wrong password refused', true);
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  // The app reopens where it was reloaded (the registration page), with the queue intact.
  await page.getByTestId('sync-indicator').waitFor();
  check('unlocked offline with the password', (await page.getByTestId('sync-indicator').innerText()).includes('1'));

  // ── Back online: the queue empties by itself ──────────────────────────────────
  await context.setOffline(false);
  await page.getByTestId('sync-indicator').click();
  await page.getByText(/Aucun enregistrement en attente/).waitFor({ timeout: 90000 });
  await page.getByTestId('sent-item').first().waitFor({ timeout: 30000 });
  check('back online → queue sent automatically', true);
  const sentLine = await page.getByTestId('sent-item').first().innerText();
  check('registration validated with a Kinshasa system ID', /PDL-KIN-\d{4}-\d{6}/.test(sentLine), sentLine);
  check('sent list names the child', sentLine.includes(childFirst), sentLine);
  await page.waitForTimeout(2000);  // the certificate PDF is drawn just after the sync
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Acte \(PDF\)/ }).click()]);
  check('certificate PDF downloadable from the Synchronisation page', (await download.path()) !== null);
  await page.screenshot({ path: resolve(SHOTS, 'phase7-synced.png') });

  // Asked from the page, as the app does: Node cannot resolve *.localhost names (local server).
  const births = await page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('pdl145t-auth')).state.accessToken;
    const res = await fetch('/api/births?limit=100', { headers: { Authorization: `Bearer ${token}` } });
    return (await res.json()).data.data;
  });
  check('the birth is on the server', births.some((b) => b.status === 'VALIDATED'), `${births.length} births`);
} catch (err) {
  check('flow completed', false, String(err).split('\n')[0]);
  await page.screenshot({ path: resolve(SHOTS, 'phase7-failure.png') });
} finally {
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
