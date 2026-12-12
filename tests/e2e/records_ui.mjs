// Browser check of the clinic records: dashboard figures by period (date of birth), the list
// behind each figure (10 rows per page) and the details panel.
//
// Creates its own clinic (in the territory of Moanda 1, so the registrar oec.moanda1 can validate),
// a nurse and a maid through the admin API, then registers through the sync API:
//   12 births born this month (one today) by the nurse, 2 drafts born today by the maid,
//   1 birth born in June last year; the registrar validates one act.
// The API only accepts births declared within 24 hours: all are registered as born in the last
// hours, then tests/e2e/set_birth_dates.py moves the older dates of birth (test clinic only).
//
// Prerequisites: login service :3003, Births API :3001, the Births frontend (dev server or
// `npx vite preview --port 4173`), and the placeholder roster (Moanda 1, oec.moanda1).
// Run from the repository root:  BIRTHS_URL=http://localhost:5173 node tests/e2e/records_ui.mjs
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { apiClient } from './browser_api.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const BASE = process.env.BIRTHS_URL ?? 'http://localhost:4173';
const ADMIN = process.env.ADMIN_URL ?? 'http://127.0.0.1:3003';
const ADMIN_USER = process.env.ADMIN_USER ?? 'admin.national.test';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Test1234!';
const REGISTRAR = process.env.REGISTRAR_USER ?? 'oec.moanda1';
const ROSTER_PASSWORD = process.env.PDL_PASS ?? 'Test1234!';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};
const letters = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const p2 = (n) => String(n).padStart(2, '0');
const now = new Date();
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const today = ymd(now);
const lastYear = now.getFullYear() - 1;
const recordedAt = () => {
  const off = -now.getTimezoneOffset();
  return `${today}T${p2(now.getHours())}:${p2(now.getMinutes())}:00${off >= 0 ? '+' : '-'}${p2(Math.trunc(Math.abs(off) / 60))}:${p2(Math.abs(off) % 60)}`;
};
const nin = () => String(100000000 + Math.floor(Math.random() * 899999999));
const tag = letters(5);
const capital = (s) => s[0].toUpperCase() + s.slice(1);

const birth = (first, birthDatetime, { father = true } = {}) => ({
  client_id: randomUUID(), recorded_at: recordedAt(), offline: false, father_unknown: !father,
  ...(father ? { father: { client_id: randomUUID(), data: { first_names: 'Albert', last_name: `Pere${capital(letters(4))}`, gender: 'M', nin: nin() } } } : {}),
  mother: { client_id: randomUUID(), data: { first_names: 'Bernadette', last_name: `Mere${capital(letters(4))}`, gender: 'F', nin: nin() } },
  child: { first_names: first, last_name: `Registre${capital(tag)}`, birth_datetime: birthDatetime, gender: 'F' },
  clinical: { apgar_1min: 8, apgar_5min: 9, pulse_oximetry_value: 97 },
  vaccines: { hepatitis_b_administered: true, bcg_administered: true, vitamin_k_administered: true },
});

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const adminApi = await apiClient(browser, ADMIN);
const birthsApi = await apiClient(browser, BASE);
const login = async (username, password) => (await adminApi('/api/auth/login', { username, password })).data.accessToken;

// ── Setup: a clinic, a nurse and a maid ───────────────────────────────────────────
const admin = await login(ADMIN_USER, ADMIN_PASSWORD);
const moanda = (await adminApi('/api/admin/clinics?q=Moanda%201', null, admin)).data.data.find((c) => c.name === 'Moanda 1');
const clinicName = `E2E Registres ${tag}`;
const clinic = await adminApi('/api/admin/clinics', { name: clinicName, code: `E2E-REG-${tag}`.toUpperCase(), area_id: moanda.area_id }, admin);
const clinicId = clinic.data?.id ?? clinic.id;
const staff = async (category, first) => {
  const username = `e2e.${category.toLowerCase()}.${letters(6)}`;
  const created = await adminApi('/api/admin/staff', { first_name: first, last_name: `Registre${capital(tag)}`, national_id: `NIN-${username}`,
    service_number: `SRV-${username}`, category, username, clinic_id: clinicId }, admin);
  const password = 'Records-password-2026';
  await adminApi('/api/auth/change-password', { username, currentPassword: created.oneTimePassword, newPassword: password });
  return { username, password, name: `${first} Registre${capital(tag)}`, token: await login(username, password) };
};
const nurse = await staff('NURSE', 'Nadine');
const maid = await staff('MAID', 'Marthe');

// ── Data: 12 births this month (one today), 2 drafts today, 1 in June last year ──────
const hoursAgo = (h) => {
  const d = new Date(now.getTime() - h * 3_600_000);
  return `${ymd(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
const thisMonth = Array.from({ length: 12 }, (_, i) => birth(`Enfant${String.fromCharCode(97 + i)}${tag}`, hoursAgo(0.1)));
const old = birth(`Ancien${tag}`, hoursAgo(0.1));
const synced = (await birthsApi('/api/births/sync', { records: [...thisMonth, old] }, nurse.token)).data.results;
check('nurse registered 13 births', synced.every((r) => r.status === 'created'), JSON.stringify(synced.map((r) => r.error ?? r.status)));
// Dates of birth: the first one today, the others earlier this month (day 1 at the earliest), one in June last year.
const dates = Object.fromEntries(thisMonth.slice(1).map((b, i) => [b.client_id, `${today.slice(0, 8)}${p2(Math.max(1, now.getDate() - 1 - i))}T0${i % 10}:15`]));
dates[old.client_id] = `${lastYear}-06-15T10:00`;
if (now.getDate() === 1) delete dates[thisMonth[1].client_id];  // keep "today" at 1 even on the 1st
const moved = execFileSync(resolve(ROOT, 'database/.venv/Scripts/python'), [resolve(ROOT, 'tests/e2e/set_birth_dates.py'), JSON.stringify(dates)]).toString().trim();
check('older dates of birth set for the test', Number(moved) === Object.keys(dates).length, moved);
const drafts = (await birthsApi('/api/births/sync', {
  records: [birth(`Brouillona${tag}`, hoursAgo(0.2), { father: false }), birth(`Brouillonb${tag}`, hoursAgo(0.2), { father: false })],
}, maid.token)).data.results;
check('maid registered 2 drafts', drafts.every((r) => r.status === 'saved_as_draft'), JSON.stringify(drafts));
// The PDF must exist before the registrar can validate (generated in the background).
await new Promise((r) => setTimeout(r, 2500));
const registrar = await login(REGISTRAR, ROSTER_PASSWORD);
const validatedChild = thisMonth[1].child.first_names;
const reg = (await adminApi(`/api/admin/staff?q=${REGISTRAR}`, null, admin)).data.data.find((x) => x.username === REGISTRAR);
const registrarName = `${reg.first_name} ${reg.last_name}`;
const validation = await birthsApi(`/api/registry/${synced[1].certificate_id}/validate`, {}, registrar);
check('registrar validated one act', validation.success === true, JSON.stringify(validation).slice(0, 160));

const errors = [];
// A dashboard figure: the link whose label is exactly this text (the activity list has other links).
const tile = (page, label) => page.locator('a').filter({ has: page.locator('p', { hasText: new RegExp(`^${label}$`) }) });
const kpi = (page, label) => tile(page, label).locator('p.text-accent-600').innerText();
try {
  // ── Dashboard figures by period ─────────────────────────────────────────────────
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder('ex: agent.test').fill(nurse.username);
  await page.getByLabel('Mot de passe').fill(nurse.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.getByText('Tableau De Bord').waitFor();
  await page.getByTestId('period-label').getByText(/du \d/).waitFor();
  const month = [await kpi(page, 'Naissances ce mois'), await kpi(page, 'Parents enregistrés'), await kpi(page, 'Actes générés'), await kpi(page, 'En attente')];
  check('this month: 14 births, 26 parents, 12 acts, 2 waiting', month.join('/') === '14/26/12/2', month.join('/'));

  await page.getByRole('button', { name: "Aujourd'hui" }).click();
  await page.getByTestId('period-label').getByText(/^Par date de naissance, le /).waitFor();
  await page.waitForTimeout(500);
  check('today: 3 births (1 + 2 drafts)', (await kpi(page, 'Naissances')) === '3', await kpi(page, 'Naissances'));

  // ── A figure opens its list, same period ────────────────────────────────────────
  await tile(page, 'Naissances').click();
  await page.waitForURL(/\/records\/births\?period=today/);
  await page.getByTestId('records-summary').getByText(/^3 résultats/).waitFor();
  check('births list for today has 3 rows', (await page.getByTestId('records-row').count()) === 3);

  await page.getByRole('button', { name: 'Ce mois' }).click();
  await page.getByTestId('records-summary').getByText(/^14 résultats/).waitFor();
  check('this month: first page shows 10 rows, page 1 of 2',
    (await page.getByTestId('records-row').count()) === 10 && (await page.getByTestId('records-page').innerText()) === 'Page 1 sur 2');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByTestId('records-page').getByText('Page 2 sur 2').waitFor();
  check('second page shows the other 4 rows', (await page.getByTestId('records-row').count()) === 4);

  await page.getByRole('button', { name: 'Période' }).click();
  await page.locator('#records-period-from').fill(`${lastYear}-06-01`);
  await page.locator('#records-period-to').fill(`${lastYear}-06-30`);
  await page.getByTestId('records-summary').getByText(/^1 résultat /).waitFor();
  check('a range of dates finds the birth of last June', (await page.getByTestId('records-table').innerText()).includes(`Ancien${tag}`));

  // ── Certificates: who issued them, who validated ────────────────────────────────
  await page.getByRole('button', { name: 'Ce mois' }).click();
  await page.getByRole('button', { name: 'Actes générés' }).click();
  await page.waitForURL(/\/records\/certificates/);
  await page.getByTestId('records-summary').getByText(/^12 résultats/).waitFor();
  const table = await page.getByTestId('records-table').innerText();
  check('acts list names the nurse who issued them', table.includes(nurse.name));
  // 12 acts = 2 pages: the validated one may be on the second.
  let validatedRow = page.getByTestId('records-row').filter({ hasText: validatedChild });
  if (await validatedRow.count() === 0) {
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByTestId('records-page').getByText('Page 2 sur 2').waitFor();
    validatedRow = page.getByTestId('records-row').filter({ hasText: validatedChild });
  }
  check('validated act shows « Validé » and the registrar who validated it',
    /Validé/.test(await validatedRow.innerText()) && (await validatedRow.innerText()).includes(registrarName), await validatedRow.innerText());

  // ── Details: child, act, parent, back, close ────────────────────────────────────
  await validatedRow.getByRole('button', { name: 'Détails' }).click();
  const panel = page.getByTestId('record-details');
  await panel.getByText('Délivré par').waitFor();
  const text = await panel.innerText();
  check('details show the child, the act (issued and validated) and the parents',
    text.includes(validatedChild) && text.includes(nurse.name) && text.includes("Validé par l'officier d'état civil")
      && text.includes('Bernadette') && text.includes('Apgar à 1 minute') && text.includes('Vitamine K'));
  check('doctor/nurse can download the act from the details', await panel.getByRole('button', { name: /Acte \(PDF\)/ }).isVisible());
  await panel.getByRole('button', { name: /Fiche du parent/ }).first().click();
  await panel.getByText('Enfants nés dans ce centre').waitFor();
  check('parent sheet lists the child', (await panel.innerText()).includes(validatedChild));
  await panel.getByRole('button', { name: 'Retour' }).click();
  await panel.getByText('Délivré par').waitFor();
  await page.keyboard.press('Escape');
  check('details close with Escape', (await page.getByTestId('record-details').count()) === 0);

  await page.getByRole('button', { name: 'Parents enregistrés' }).click();
  await page.getByTestId('records-summary').getByText(/^26 résultats/).waitFor();
  check('parents list: 26 parents this month', true);
  await page.getByRole('button', { name: 'En attente' }).click();
  await page.getByTestId('records-summary').getByText(/^2 résultats/).waitFor();
  check('waiting list: the 2 drafts', (await page.getByTestId('records-table').innerText()).includes(maid.name));

  // ── Maid: sees the lists, cannot download acts ──────────────────────────────────
  const maidPage = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  maidPage.on('pageerror', (e) => errors.push(String(e)));
  await maidPage.goto(`${BASE}/login`);
  await maidPage.getByPlaceholder('ex: agent.test').fill(maid.username);
  await maidPage.getByLabel('Mot de passe').fill(maid.password);
  await maidPage.getByRole('button', { name: 'Se connecter' }).click();
  await maidPage.getByText('Tableau De Bord').waitFor();
  await tile(maidPage, 'Actes générés').click();
  await maidPage.getByTestId('records-summary').getByText(/^12 résultats/).waitFor();
  await maidPage.getByRole('button', { name: 'Détails' }).first().click();
  await maidPage.getByTestId('record-details').getByText('Délivré par').waitFor();
  check('maid sees the acts on phone, without the PDF download',
    (await maidPage.getByTestId('record-details').getByRole('button', { name: /Acte \(PDF\)/ }).count()) === 0);

  // ── Other clinics see none of it ────────────────────────────────────────────────
  const other = await login('inf1.moanda1', ROSTER_PASSWORD);
  const otherList = (await birthsApi(`/api/records/births?period=range&from=${lastYear}-01-01&to=${today}`, null, other)).data;
  check('another clinic of the territory sees none of these births',
    !otherList.rows.some((r) => String(r.last_name).includes(capital(tag))));
  const foreign = await birthsApi(`/api/records/births/${thisMonth[0].client_id}`, null, other);
  check("another clinic cannot open this clinic's birth", foreign.success === false, JSON.stringify(foreign).slice(0, 120));
} catch (err) {
  check('flow completed', false, String(err).split('\n')[0]);
}
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed — test clinic: ${clinicName}`);
process.exit(results.every(Boolean) ? 0 : 1);
