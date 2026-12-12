// Screenshots of every Births screen, per role, at phone (360px) and desktop (1280px) widths.
// Used to compare the look before and after a restyle; it checks nothing.
//
// Prerequisites: services from .claude/skills/run-pdl145t/start.sh (Births dev server on :5173),
// the placeholder roster (inf1.moanda1, aide1.moanda1, oec.moanda1; password Test1234!).
// Run from the repository root:  node tests/e2e/restyle_shots.mjs <label>
//   WALK=1 also registers a birth through the 8 steps (screenshot of each step), downloads its
//   pre-registration PDF, validates it as the civil registrar, downloads the validated PDF and
//   opens its public verification page. This adds test data to the database.
// Output: .run-logs/shots/restyle/<label>/
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');

const BASE = process.env.BIRTHS_URL ?? 'http://localhost:5173';
const PASS = process.env.PDL_PASS ?? 'Test1234!';
const OUT = resolve(ROOT, '.run-logs/shots/restyle', process.argv[2] ?? 'current');
const WALK = process.env.WALK === '1';
const VIEWPORTS = { phone: { width: 360, height: 780 }, desktop: { width: 1280, height: 860 } };
mkdirSync(OUT, { recursive: true });

const letters = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const errors = [];

async function shoot(page, name) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(300);
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(size);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${name}-${vp}.png`, fullPage: true });
  }
  await page.setViewportSize(VIEWPORTS.desktop);
}

async function session(browser, username) {
  const context = await browser.newContext({ viewport: VIEWPORTS.desktop, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${username}: ${e}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${username}: ${m.text()}`));
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[autocomplete="username"], input[placeholder="ex: agent.test"]', username);
  await page.fill('input[type="password"]', PASS);
  await page.click('button[type="submit"]');
  await page.waitForSelector('input[type="password"]', { state: 'detached', timeout: 15000 });
  return { context, page };
}

// Public pages load normally; signed-in pages navigate inside the app, because a reload asks
// for the password again (the offline key lives in memory only).
async function visit(page, path, name) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  await shoot(page, name);
}

async function go(page, path, name) {
  await page.evaluate((p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);
  await shoot(page, name);
}

async function download(page, button, file) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), button.click()]);
  await dl.saveAs(`${OUT}/${file}`);
  return dl.suggestedFilename();
}

const next = (page) => page.getByRole('button', { name: /Suivant|Valider l'enregistrement/ }).click();

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });

// Public pages
{
  const page = await (await browser.newContext({ viewport: VIEWPORTS.desktop })).newPage();
  await visit(page, '/login', '01-login');
  await visit(page, '/verifier', '40-verify-idle');
  await visit(page, '/verifier/00000000-0000-4000-8000-000000000000', '41-verify-not-found');
}

// Nurse
const childName = `Restyle${letters(5)}`;
let certId = null;
{
  const { page } = await session(browser, 'inf1.moanda1');
  await shoot(page, '02-dashboard-nurse');
  await page.reload({ waitUntil: 'networkidle' });
  await shoot(page, '05-unlock');
  await page.fill('input[type="password"]', PASS);
  await page.click('button[type="submit"]');
  await page.waitForSelector('input[type="password"]', { state: 'detached', timeout: 15000 });
  await go(page, '/births/drafts', '20-drafts');
  await go(page, '/parents/reviews', '21-reviews');
  await go(page, '/births/refused', '22-refused');
  await go(page, '/sync', '23-sync');
  await go(page, '/births/new', '10-step1-search');
  if (WALK) {
    await page.getByRole('button', { name: /Continuer sans recherche/ }).click();
    for (const [i, who] of [[2, 'father'], [3, 'mother']]) {
      await page.getByLabel('Prénom(s)').fill(who === 'father' ? 'Pierre' : 'Marie');
      await page.getByLabel('Nom', { exact: true }).fill(who === 'father' ? 'Kabila' : 'Mbuyi');
      await page.getByLabel(/^Numéro d'Identité/).fill(String(100000000 + Math.floor(Math.random() * 899999999)));
      await shoot(page, `1${i}-step${i}-${who}`);
      await next(page);
    }
    await page.getByLabel('Prénom(s)').fill(childName);
    await page.getByLabel('Nom', { exact: true }).fill('Kabila');
    await page.getByLabel('Date et heure de naissance').fill('2026-12-12T08:30');
    await page.getByText('Masculin', { exact: true }).click();
    await page.getByText('Unique', { exact: true }).click();
    await shoot(page, '14-step4-child');
    await next(page);
    await page.getByLabel('Apgar à 1 minute').fill('8');
    await page.getByLabel('Apgar à 5 minutes').fill('9');
    await page.getByLabel('SpO₂ (%)').fill('97');
    await shoot(page, '15-step5-clinical');
    await next(page);
    await shoot(page, '16-step6-vaccines');
    await next(page);
    await shoot(page, '17-step7-summary');
    await next(page);
    await page.getByTestId('outcome-created').waitFor({ timeout: 20000 });
    await page.waitForTimeout(2500); // the PDF is generated in the background
    await shoot(page, '18-step8-certificate');
    await download(page, page.getByRole('button', { name: /Télécharger l'acte \(PDF\)/ }), 'acte_pre_enregistrement.pdf');
    await go(page, '/', '03-dashboard-nurse-after');
  }
}

// Maid
{
  const { page } = await session(browser, 'aide1.moanda1');
  await shoot(page, '04-dashboard-maid');
}

// Civil registrar
{
  const { page } = await session(browser, 'oec.moanda1');
  await shoot(page, '30-registry');
  if (WALK) {
    const card = page.getByTestId('registry-card').filter({ hasText: childName });
    await card.getByRole('button', { name: /Valider l'acte/ }).click();
    await card.getByTestId('registry-validated').waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await card.scrollIntoViewIfNeeded();
    await shoot(page, '31-registry-validated');
    const file = await download(page, card.getByRole('button', { name: /Acte validé \(PDF\)/ }), 'acte_valide.pdf');
    certId = file.replace(/^acte_naissance_|\.pdf$/g, '');
  }
}

if (certId) {
  const page = await (await browser.newContext({ viewport: VIEWPORTS.desktop })).newPage();
  await visit(page, `/verifier/${certId}`, '42-verify-valid');
}

await browser.close();
console.log(`shots in ${OUT}`);
if (errors.length) console.log('browser errors:\n  ' + [...new Set(errors)].join('\n  '));
