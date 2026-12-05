// Browser check of "Doublons possibles": a nurse merges a duplicate and separates a wrong
// national-ID link.
//
// Prerequisites: login service :3003, Births API :3001, and the Births production build served
// by `npx vite preview --port 4173` in births/frontend.
// Run from the repository root:  node tests/e2e/parent_review_ui.mjs
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const BASE = process.env.BIRTHS_URL ?? 'http://localhost:4173';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};
const word = () => Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)])
  .join('').replace(/^./, (c) => c.toUpperCase());
const nin = () => String(100_000_000 + Math.floor(Math.random() * 899_999_999));
function nowWithOffset(hoursAgo = 0) {
  const d = new Date(Date.now() - hoursAgo * 3_600_000);
  const p = (n) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    + `${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}
const reg = (motherData, child) => ({
  client_id: randomUUID(), recorded_at: nowWithOffset(), offline: false, father_unknown: true,
  mother: { client_id: randomUUID(), data: { gender: 'F', ...motherData } },
  child: { first_names: child, last_name: 'Revue', birth_datetime: nowWithOffset(1).slice(0, 16), gender: 'F' },
});

// ── Raise one flag of each kind through real syncs ─────────────────────────────────
const token = (await (await fetch('http://127.0.0.1:3003/api/auth/login', { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'agent.test', password: 'Test1234!' }) })).json()).data.accessToken;
const sync = async (...records) => (await (await fetch('http://127.0.0.1:3001/api/births/sync', { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ records }) })).json()).data.results;
const dupLast = word();
const ninLast = word();
const shared = nin();
const childDup = `Dup${word().toLowerCase()}`;
const childLink = `Lien${word().toLowerCase()}`;
await sync(reg({ first_names: 'Imani', last_name: dupLast, birth_date: '1991-07-07', phone: '+243810000001' }, `Un${word().toLowerCase()}`));
await sync(reg({ first_names: 'Imani', last_name: dupLast, birth_date: '1991-07-07', phone: '+243810000002' }, childDup));
await sync(reg({ first_names: 'Ruth', last_name: ninLast, nin: shared }, `Deux${word().toLowerCase()}`));
await sync(reg({ first_names: 'Grace', last_name: ninLast, nin: shared }, childLink));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const page = await (await browser.newContext()).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => d.accept());
try {
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder('ex: agent.test').fill('agent.test');
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const link = page.getByTestId('reviews-link');
  await link.getByText(/\(\d+\)/).waitFor();
  check('dashboard shows the number of possible duplicates', Number((await link.innerText()).match(/\((\d+)\)/)[1]) >= 2);
  await link.click();

  const dup = page.getByTestId('review-card').filter({ hasText: childDup });
  await dup.waitFor();
  check('duplicate card compares the new and existing records',
        (await dup.innerText()).includes('Nouvelle fiche') && (await dup.innerText()).includes('Fiche existante'));
  check('different phone numbers highlighted', (await dup.locator('td.font-semibold').count()) >= 2);
  await page.screenshot({ path: resolve(ROOT, '.run-logs/shots/parent-review.png'), fullPage: true });
  await dup.getByRole('button', { name: /Même personne — fusionner/ }).click();
  await dup.getByTestId('review-done').getByText('Fiches fusionnées').waitFor();
  check('merged', true);

  const lnk = page.getByTestId('review-card').filter({ hasText: childLink });
  check('link card shows what was typed', (await lnk.innerText()).includes("Saisi sur l'appareil") && (await lnk.innerText()).includes('Grace'));
  await lnk.getByRole('button', { name: /Lien erroné — séparer/ }).click();
  const corrected = nin();
  await lnk.getByLabel("Numéro d'identité corrigé").fill(corrected);
  await lnk.getByRole('button', { name: 'Séparer' }).click();
  await lnk.getByTestId('review-done').getByText(/Lien annulé/).waitFor();
  check('wrong link separated', true);

  const found = await page.request.get(`${BASE}/api/parents?nin=${corrected}`, { headers: { Authorization: `Bearer ${token}` } });
  const parents = (await found.json()).data.data;
  check('Grace now has her own record with the corrected number',
        parents.length === 1 && parents[0].first_names === 'Grace', JSON.stringify(parents).slice(0, 150));

  await page.reload();
  await page.getByLabel('Mot de passe').fill('Test1234!');
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  await page.getByRole('heading', { name: 'Doublons possibles' }).waitFor();
  await page.waitForTimeout(1500);
  const left = await page.getByTestId('review-card').allInnerTexts();
  check('both flags left the list', !left.some((t) => t.includes(childDup) || t.includes(childLink)));
} catch (err) {
  check('flow completed', false, String(err).split('\n')[0]);
} finally {
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
