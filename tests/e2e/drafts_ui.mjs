// Browser check of "Brouillons à confirmer": a maid's drafts are confirmed or rejected by a nurse.
//
// Prerequisites: login service :3003, Births API :3001, and the Births production build served
// by `npx vite preview --port 4173` in births/frontend.
// Run from the repository root:  node tests/e2e/drafts_ui.mjs
// Against the local test server (ADMIN_USER and ADMIN_PASSWORD: a super administrator there):
//   BIRTHS_URL=https://births.bcs.localhost:9443 ADMIN_URL=https://admin.bcs.localhost:9443 node tests/e2e/drafts_ui.mjs
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { apiClient } from './browser_api.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const BASE = process.env.BIRTHS_URL ?? 'http://localhost:4173';
const ADMIN = process.env.ADMIN_URL ?? 'http://127.0.0.1:3003';  // Administration and login API
const ADMIN_USER = process.env.ADMIN_USER ?? 'admin.national.test';  // a super administrator
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Test1234!';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};
const letters = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');

function nowWithOffset(hoursAgo = 0) {
  const d = new Date(Date.now() - hoursAgo * 3_600_000);
  const p = (n) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    + `${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}
const draft = (first) => ({
  client_id: randomUUID(), recorded_at: nowWithOffset(), offline: false, father_unknown: true,
  mother: { client_id: randomUUID(), data: { first_names: 'Furaha', last_name: 'Brouillon', gender: 'F' } },
  child: { first_names: first, last_name: 'Brouillon', birth_datetime: nowWithOffset(2).slice(0, 16), gender: 'M' },
  vaccines: { hepatitis_b_administered: true, bcg_administered: true },
});

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const adminApi = await apiClient(browser, ADMIN);
const birthsApi = await apiClient(browser, BASE);
const login = async (username, password) => (await adminApi('/api/auth/login', { username, password })).data.accessToken;

// ── A maid (created through the admin API) registers two drafts ───────────────────
const admin = await login(ADMIN_USER, ADMIN_PASSWORD);
// The maid works at the nurse's clinic, whose drafts the nurse confirms.
const nurse = (await adminApi('/api/admin/staff?q=agent.test', null, admin)).data.data.find((s) => s.username === 'agent.test');
const maidName = `e2e.maid.${letters(6)}`;
const created = await adminApi('/api/admin/staff', { first_name: 'Aimée', last_name: 'Test', national_id: `NIN-${maidName}`,
  service_number: `SRV-${maidName}`, category: 'MAID', username: maidName, clinic_id: nurse.clinic_id }, admin);
const maidPassword = 'Maid-password-2026';
await adminApi('/api/auth/change-password', { username: maidName, currentPassword: created.oneTimePassword, newPassword: maidPassword });
const maid = await login(maidName, maidPassword);
const toConfirm = `Jean${letters(5)}`;
const toReject = `Paul${letters(5)}`;
const synced = (await birthsApi('/api/births/sync', { records: [draft(toConfirm), draft(toReject)] }, maid)).data.results;
check('maid registered two drafts', synced.every((r) => r.status === 'saved_as_draft'), JSON.stringify(synced));

const errors = [];
try {
  // ── The maid has no confirmation screen ────────────────────────────────────────
  const maidPage = await (await browser.newContext()).newPage();
  await maidPage.goto(`${BASE}/login`);
  await maidPage.getByPlaceholder('ex: agent.test').fill(maidName);
  await maidPage.getByLabel('Mot de passe').fill(maidPassword);
  await maidPage.getByRole('button', { name: 'Se connecter' }).click();
  await maidPage.getByText('Tableau De Bord').waitFor();
  check('maid dashboard has no "Brouillons à confirmer"', (await maidPage.getByTestId('drafts-link').count()) === 0);

  // ── The nurse confirms one and rejects the other ───────────────────────────────
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder('ex: agent.test').fill('agent.test');
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const link = page.getByTestId('drafts-link');
  await link.getByText(/\(\d+\)/).waitFor();
  const count = Number((await link.innerText()).match(/\((\d+)\)/)[1]);
  check('dashboard shows the number of drafts', count >= 2, `${count}`);
  await link.click();

  const card1 = page.getByTestId('draft-card').filter({ hasText: toConfirm });
  await card1.waitFor();
  check('draft shows who registered it and the vaccines',
        (await card1.innerText()).includes('Aimée Test') && (await card1.innerText()).includes('BCG ✓'));
  await card1.getByRole('button', { name: /Confirmer et délivrer/ }).click();
  const confirmed = card1.getByTestId('draft-confirmed');
  await confirmed.waitFor();
  check('confirmed → Kinshasa system ID shown', /PDL-KIN-\d{4}-\d{6}/.test(await confirmed.innerText()), await confirmed.innerText());
  await page.waitForTimeout(2000);  // the PDF is drawn just after confirmation
  const [download] = await Promise.all([page.waitForEvent('download'), card1.getByRole('button', { name: /Acte \(PDF\)/ }).click()]);
  check('certificate downloaded', (await download.path()) !== null);

  const card2 = page.getByTestId('draft-card').filter({ hasText: toReject });
  await card2.getByRole('button', { name: 'Rejeter' }).click();
  const confirmReject = card2.getByRole('button', { name: 'Confirmer le rejet' });
  check('rejecting needs a reason', await confirmReject.isDisabled());
  await card2.getByLabel('Raison du rejet').fill('Erreur de saisie, enfant déjà déclaré');
  await confirmReject.click();
  await card2.getByTestId('draft-rejected').waitFor();
  check('rejected', true);
  await page.screenshot({ path: resolve(ROOT, '.run-logs/shots/drafts-page.png'), fullPage: true });

  await page.reload();
  await page.getByRole('heading', { name: 'Déverrouiller' }).waitFor();
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  await page.getByRole('heading', { name: 'Brouillons à confirmer' }).waitFor();
  await page.waitForTimeout(1500);
  const remaining = await page.getByTestId('draft-card').allInnerTexts();
  check('both drafts left the list after reload', !remaining.some((t) => t.includes(toConfirm) || t.includes(toReject)));
} catch (err) {
  check('flow completed', false, String(err).split('\n')[0]);
} finally {
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
