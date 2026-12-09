// Log into the PDL-145T frontends in a headless system browser and screenshot the result.
// Usage: node driver.mjs [births|statistics|admin|all]   (default: all)
// Env: PDL_USER / PDL_PASS (default: inf1.moanda1 for births — Births accepts clinic staff only —
//      and admin.national.test for statistics and admin; password Test1234!),
//      SHOT_DIR (default: <repo>/.run-logs/shots), BROWSER_CHANNEL (msedge|chrome, default msedge).
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SHOT_DIR = process.env.SHOT_DIR ?? resolve(ROOT, '.run-logs/shots');
const PASS = process.env.PDL_PASS ?? 'Test1234!';
mkdirSync(SHOT_DIR, { recursive: true });

const apps = {
  births: {
    url: 'http://localhost:5173/login',
    user: 'input[placeholder="ex: agent.test"]',
    login: process.env.PDL_USER ?? 'inf1.moanda1',
  },
  statistics: {
    url: 'http://localhost:5174/',
    user: 'input[type="text"]',
    login: process.env.PDL_USER ?? 'admin.national.test',
  },
  admin: {
    url: 'http://localhost:5175/',
    user: 'input[autocomplete="username"]',
    login: process.env.PDL_USER ?? 'admin.national.test',
  },
};

const which = process.argv[2] ?? 'all';
const targets = which === 'all' ? Object.keys(apps) : [which];

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
let failed = false;
for (const name of targets) {
  const app = apps[name];
  if (!app) throw new Error(`unknown app ${name}`);
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(app.url, { waitUntil: 'networkidle' });
  await page.screenshot({ path: `${SHOT_DIR}/${name}-login.png` });
  await page.fill(app.user, app.login);
  await page.fill('input[type="password"]', PASS);
  await page.click('button[type="submit"]');
  // Success = the password field goes away (each app swaps the login form for a dashboard).
  const ok = await page.waitForSelector('input[type="password"]', { state: 'detached', timeout: 15000 })
    .then(() => true, () => false);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.screenshot({ path: `${SHOT_DIR}/${name}-after-login.png`, fullPage: true });
  console.log(`${name}: login ${ok ? 'OK' : 'FAILED'} -> ${page.url()}  shots: ${SHOT_DIR}/${name}-*.png`);
  if (errors.length) console.log(`${name}: console errors:\n  ` + errors.join('\n  '));
  if (!ok) failed = true;
}
await browser.close();
process.exit(failed ? 1 : 0);
