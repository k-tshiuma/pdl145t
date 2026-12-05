// Browser part of certificate_verify.py: opens the link from a certificate's QR code
// (through the HTTPS proxy), an unknown code, and a code typed by hand.
// Usage: node tests/e2e/certificate_verify_ui.mjs <qr link> <certificate id>
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(ROOT, '.claude/skills/run-pdl145t/package.json'));
const { chromium } = require('playwright-core');
const [qrLink, certId] = process.argv.slice(2);
const base = qrLink.slice(0, qrLink.indexOf('/verifier/'));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true });
const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 420, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.goto(qrLink);  // exactly what a phone opens when scanning the QR code
  await page.getByTestId('verdict-valid').waitFor({ timeout: 20000 });
  check('scanned link opens the page without signing in: "Acte authentique"', true);
  const details = await page.getByTestId('verify-details').innerText();
  check('details shown for comparison (identifier, clinic)', /PDL-KIN-\d{4}-\d{6}/.test(details) && details.includes('Kinshasa'));
  await page.screenshot({ path: resolve(ROOT, '.run-logs/shots/verify-valid.png'), fullPage: true });

  await page.goto(`${base}/verifier/${randomUUID()}`);
  await page.getByTestId('verdict-not-found').waitFor();
  check('unknown code → "Acte introuvable"', true);

  await page.getByLabel('Vérifier un autre acte').fill(certId);
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await page.getByTestId('verdict-valid').waitFor();
  check('code typed by hand → verified', true);
} catch (err) {
  check('browser flow completed', false, String(err).split('\n')[0]);
} finally {
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
}
process.exit(failed ? 1 : 0);
