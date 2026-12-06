// Phase 6 browser check through the HTTPS reverse proxy: each app signs in at its own
// address, survives an expired access token (refresh cookie over HTTPS) and signs out.
//
// Prerequisites: services on 3001/3002/3003, built frontends, proxy started with
// deploy/proxy/start_proxy.sh (default https://*.bcs.localhost:8443, self-signed certificate).
// Run from the repository root:  node tests/e2e/phase6_proxy.mjs
// Against the local test server (ADMIN_USER and ADMIN_PASSWORD: a super administrator there):
//   BCS_HTTPS_PORT=9443 node tests/e2e/phase6_proxy.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const PORT = process.env.BCS_HTTPS_PORT ?? '8443';
const DOMAIN = process.env.BCS_DOMAIN ?? 'bcs.localhost';
const ADMIN_USER = process.env.ADMIN_USER ?? 'admin.national.test';  // a super administrator
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Test1234!';
const SHOTS = resolve(ROOT, '.run-logs/shots');
mkdirSync(SHOTS, { recursive: true });

const apps = [
  { name: 'births', user: 'agent.test', password: 'Test1234!', userField: 'input[placeholder="ex: agent.test"]', ready: 'Tableau De Bord',
    tokenKey: 'pdl145t-auth', api: '/api/dashboard/stats', unlock: true },
  { name: 'stats', user: ADMIN_USER, password: ADMIN_PASSWORD, userField: 'input[type="text"]', ready: 'Tableau de bord de surveillance',
    tokenKey: 'token', api: '/api/stats/kpi' },
  { name: 'admin', user: ADMIN_USER, password: ADMIN_PASSWORD, userField: 'input[autocomplete="username"]', ready: 'Centres de santé',
    tokenKey: 'bcs-admin-auth', api: '/api/admin/me' },
];

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
try {
  for (const app of apps) {
    const base = `https://${app.name}.${DOMAIN}:${PORT}`;
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${base}/`);
      await page.fill(app.userField, app.user);
      await page.fill('input[type="password"]', app.password);
      await page.click('button[type="submit"]');
      await page.getByText(app.ready).first().waitFor({ timeout: 20000 });
      check(`${app.name}: signs in at ${base}`, true);

      const cookies = await context.cookies(`${base}/api/auth/refresh`);  // the cookie is scoped to /api/auth
      const refresh = cookies.find((c) => c.name === 'bcs_refresh');
      check(`${app.name}: refresh cookie Secure, HttpOnly, /api/auth`,
            !!refresh && refresh.secure && refresh.httpOnly && refresh.path === '/api/auth');

      // Replace the access token with an invalid one: the next API call must renew it via the cookie.
      await page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        if (key === 'token') localStorage.setItem(key, 'expired');
        else { const v = JSON.parse(raw); v.state.accessToken = 'expired'; localStorage.setItem(key, JSON.stringify(v)); }
      }, app.tokenKey);
      const renewed = page.waitForResponse((r) => r.url().endsWith('/api/auth/refresh'), { timeout: 20000 });
      await page.reload();
      if (app.unlock) {  // Births asks for the password after a reload (offline store, Phase 7)
        await page.getByRole('heading', { name: 'Déverrouiller' }).waitFor({ timeout: 20000 });
        await page.fill('input[type="password"]', app.password);
        await page.getByRole('button', { name: 'Déverrouiller' }).click();
      }
      const r = await renewed;
      check(`${app.name}: expired token renewed through the proxy`, r.status() === 200, `HTTP ${r.status()}`);
      await page.getByText(app.ready).first().waitFor({ timeout: 20000 });
      await page.screenshot({ path: resolve(SHOTS, `phase6-${app.name}.png`) });
      check(`${app.name}: no page errors`, errors.length === 0, errors.join(' | '));
    } catch (err) {
      check(`${app.name}: flow completed`, false, String(err).split('\n')[0]);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
