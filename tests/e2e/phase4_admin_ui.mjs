// Phase 4 browser check: an admin creates a clinic and a nurse, the nurse signs into Births
// with the one-time password and must change it, and the audit log shows it all.
//
// Prerequisites: PostgreSQL migrated, login service :3003, Births API :3001, Births UI :5173,
// Admin UI :5175. Uses playwright-core from the run-pdl145t skill (cd .claude/skills/run-pdl145t && npm install).
//
// Run from the repository root:  node tests/e2e/phase4_admin_ui.mjs
// Against the local test server (ADMIN_USER and ADMIN_PASSWORD: a super administrator there):
//   ADMIN_URL=https://admin.bcs.localhost:9443 BIRTHS_URL=https://births.bcs.localhost:9443 node tests/e2e/phase4_admin_ui.mjs
// Screenshots: .run-logs/shots/phase4-*.png
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');

const SHOTS = resolve(ROOT, '.run-logs/shots');
mkdirSync(SHOTS, { recursive: true });
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:5175';
const BIRTHS = process.env.BIRTHS_URL ?? 'http://localhost:5173';
const ADMIN_USER = process.env.ADMIN_USER ?? 'admin.national.test';  // a super administrator
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Test1234!';
const suffix = Date.now().toString(36);
const clinicName = `E2E Centre Goma ${suffix}`;
const nurse = `e2e.nurse.${suffix}`;
const newPassword = 'Goma-ville-volcan-26';

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const errors = [];
const newPage = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  return page;
};
const shot = (page, name) => page.screenshot({ path: resolve(SHOTS, `phase4-${name}.png`), fullPage: true });

try {
  // ── Admin signs in ────────────────────────────────────────────────────────────
  const admin = await newPage();
  await admin.goto(`${ADMIN}/login`);
  await admin.getByLabel("Nom d'utilisateur").fill(ADMIN_USER);
  await admin.getByLabel('Mot de passe').fill(ADMIN_PASSWORD);
  await admin.getByRole('button', { name: 'Se connecter' }).click();
  await admin.waitForURL('**/clinics');
  await admin.getByRole('row').nth(1).waitFor();  // a header row, then at least one clinic
  check('super admin signs in and sees the clinics', true);
  await shot(admin, '1-clinics');

  // ── Creates a clinic in Goma (Nord-Kivu) ──────────────────────────────────────
  await admin.getByRole('button', { name: 'Nouveau centre' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Nom du centre').fill(clinicName);
  await dialog.getByLabel('Code').fill(`CS-GOM-${suffix}`.toUpperCase());
  await dialog.getByLabel('Province').selectOption({ label: 'Nord-Kivu' });
  await dialog.getByLabel('Territoire ou ville').selectOption({ label: 'Goma (ville)' });
  await shot(admin, '2-new-clinic');
  await dialog.getByRole('button', { name: 'Créer le centre' }).click();
  await admin.getByText(clinicName).waitFor();
  check('clinic created and listed', true);

  // ── Creates a nurse assigned to it ────────────────────────────────────────────
  await admin.getByRole('link', { name: 'Personnel' }).click();
  await admin.getByRole('button', { name: 'Nouveau compte' }).click();
  const form = admin.getByRole('dialog');
  await form.getByLabel('Prénom').fill('Esther');
  await form.getByLabel('Nom', { exact: true }).fill('Kahindo');
  await form.getByLabel('Catégorie').selectOption('NURSE');
  await form.getByLabel("N° national d'identité").fill(`NIN-${suffix}`);
  await form.getByLabel('N° de service').fill(`SRV-${suffix}`);
  await form.getByLabel("Nom d'utilisateur").fill(nurse);
  await form.getByLabel('Centre de santé').selectOption({ label: `${clinicName} — Goma` });
  await form.getByRole('button', { name: 'Créer le compte' }).click();
  const oneTime = (await admin.getByTestId('one-time-password').textContent()).trim();
  check('one-time password shown once', /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/.test(oneTime), oneTime);
  await shot(admin, '3-one-time-password');
  await admin.getByRole('button', { name: "J'ai noté le mot de passe" }).click();
  await admin.getByText(nurse).waitFor();
  check('nurse listed with a provisional password', await admin.getByRole('row', { name: new RegExp(nurse) }).getByText('Provisoire').isVisible());

  // ── Nurse signs into Births and must change the password ─────────────────────
  const births = await newPage();
  await births.goto(`${BIRTHS}/login`);
  await births.getByPlaceholder('ex: agent.test').fill(nurse);
  await births.getByLabel('Mot de passe').fill(oneTime);
  await births.getByRole('button', { name: 'Se connecter' }).click();
  await births.getByText('Nouveau mot de passe').first().waitFor();
  check('Births asks for a new password at first login', true);
  await shot(births, '4-births-change-password');
  await births.getByLabel('Nouveau mot de passe').fill('short');
  await births.getByLabel('Confirmer le mot de passe').fill('short');
  await births.getByRole('button', { name: 'Enregistrer et se connecter' }).click();
  check('too-short password refused', await births.getByText('Au moins 10 caractères').first().isVisible());
  await births.getByLabel('Nouveau mot de passe').fill(newPassword);
  await births.getByLabel('Confirmer le mot de passe').fill(newPassword);
  await births.getByRole('button', { name: 'Enregistrer et se connecter' }).click();
  await births.getByText('Tableau De Bord').waitFor();
  check('nurse reaches the Births dashboard', (await births.getByText('NURSE').count()) > 0);
  await shot(births, '5-births-dashboard');

  // ── Admin sees it in the staff list and the audit log ────────────────────────
  await admin.reload();
  await admin.getByText(nurse).waitFor();
  check('provisional badge gone after the change',
        !(await admin.getByRole('row', { name: new RegExp(nurse) }).getByText('Provisoire').isVisible()));
  await admin.getByRole('link', { name: "Journal d'audit" }).click();
  await admin.getByText('Journal intègre').waitFor();
  check('audit chain reported intact', true);
  for (const action of ['PASSWORD_CHANGED', 'STAFF_CREATED', 'CLINIC_CREATED']) {
    check(`audit shows ${action}`, (await admin.getByText(action, { exact: true }).count()) > 0);
  }
  await shot(admin, '6-audit');
} catch (err) {
  check('flow completed', false, String(err).split('\n')[0]);
} finally {
  await browser.close();
}

check('no browser errors', errors.length === 0, errors.join(' | '));
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed — screenshots in ${SHOTS}`);
process.exit(failed ? 1 : 0);
