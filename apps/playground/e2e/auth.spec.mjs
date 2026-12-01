/**
 * Driven auth journeys (one-app G1b) on the playground's web export against a DEV account API (never production).
 *
 *   EXPO_PUBLIC_AUTH_API_BASE=http://127.0.0.1:8130 npx expo export --platform web --clear --output-dir <dir>   (apps/playground)
 *   npx serve -s <dir> -l tcp://127.0.0.1:4180                                                                    (background)
 *   php artisan cache:clear   (dev API: sign-up is limited to 5 per IP per hour, so clear between runs)
 *   AUTH_MAIL_LOG=<server>/storage/logs/mail.log node e2e/auth.spec.mjs
 *
 * The dev API (MAIL_MAILER=log) writes every email to AUTH_MAIL_LOG; the journeys read the sign-in link and the
 * security code from it. Accounts: TWO_FA_EMAIL (email 2FA on) with TWO_FA_PASSWORD, plus a fresh address per run.
 * Exits non-zero on any failed assertion. Screenshots: <kit>/.playwright-mcp/onepl-auth-*.png.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(here, '..', '..', '..', '.playwright-mcp');
mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.PLAYGROUND_URL || 'http://127.0.0.1:4180';
const API = process.env.AUTH_API_BASE || 'http://127.0.0.1:8130';
const MAIL_LOG = process.env.AUTH_MAIL_LOG;
const TWO_FA_EMAIL = process.env.TWO_FA_EMAIL || 'two.g1b@dev.test';
const TWO_FA_PASSWORD = process.env.TWO_FA_PASSWORD || 'Str0ng!Passphrase';
if (!MAIL_LOG) { console.log('ASSERT-FAIL AUTH_MAIL_LOG is required'); process.exit(1); }
if (/cleartexteditions\.com/.test(API)) { console.log('ASSERT-FAIL refusing to run against production'); process.exit(1); }

let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const shot = async (page, name) => { await page.screenshot({ path: join(SHOTS, `onepl-auth-${name}.png`), fullPage: true }); console.log(`SHOT onepl-auth-${name}.png`); };

/** The newest email to `to` in the dev mail log, quoted-printable decoded. */
function lastMailTo(to) {
  const raw = readFileSync(MAIL_LOG, 'utf8');
  const parts = raw.split(/\n(?=\[\d{4}-\d{2}-\d{2} [\d:]+\] \w+\.DEBUG: )/).filter((p) => p.includes(`To: ${to}`));
  const last = parts.at(-1) ?? '';
  return last.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
const mailCount = (to) => readFileSync(MAIL_LOG, 'utf8').split(`To: ${to}`).length - 1;
async function waitForMail(to, before, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (mailCount(to) > before) return lastMailTo(to); await new Promise((r) => setTimeout(r, 300)); }
  throw new Error(`no new email to ${to}`);
}

const browser = await chromium.launch();
const errors = [];
async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGE-ERROR', e.message); });
  const apiCalls = [];
  page.on('request', (r) => { if (r.url().startsWith(API)) apiCalls.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  return { ctx, page, apiCalls };
}
const byId = (page, id) => page.getByTestId(id).first();
const text = async (page, id) => (await byId(page, id).innerText()).trim();

// 1. Providers: with complete (placeholder) config the web shows Google's own GIS button and Apple's; no throw.
{
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/auth?providers=all`, { waitUntil: 'networkidle' });
  await byId(page, 'auth-step-start').waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500); // GIS renders its button in an iframe
  assert(await byId(page, 'auth-google').count() === 1, 'web: Google button present (Google Identity Services host)');
  assert(await page.locator('[data-testid="auth-google"] iframe, [data-testid="auth-google"] div[role="button"]').count() > 0, 'web: GIS rendered its own button inside the host');
  assert(await byId(page, 'auth-apple').count() === 1, 'web: Apple button present (Apple JS SDK on press)');
  await shot(page, '01-start-providers');
  await ctx.close();
}

// 2. Email + password: no provider config → no Google/Apple buttons; sign up a new account; manage account.
const fresh = `new.g1b.${Date.now()}@dev.test`;
{
  const { ctx, page, apiCalls } = await newPage();
  await page.goto(`${BASE}/auth`, { waitUntil: 'networkidle' });
  await byId(page, 'auth-step-start').waitFor({ timeout: 20000 });
  assert(await byId(page, 'auth-google').count() === 0 && await byId(page, 'auth-apple').count() === 0, 'no provider config → no Google or Apple button');
  assert((await text(page, 'auth-intro')).includes('Clear Text Editions account'), 'intro names the account from config, no brand copy in the kit');
  await shot(page, '02-start-email-only');
  await byId(page, 'auth-toggle-register').click();
  assert((await text(page, 'auth-title')) === 'Create your account', 'sign-up mode');
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(fresh);
  await byId(page, 'auth-use-password').click();
  await byId(page, 'auth-name').fill('New Reader');
  await byId(page, 'auth-password').fill('Str0ng!Passphrase');
  await shot(page, '03-sign-up-form');
  await byId(page, 'auth-submit').click();
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert((await text(page, 'account-email')) === fresh, `signed up and signed in as ${fresh}`);
  assert(apiCalls.includes('POST /api/register'), 'POST /api/register reached the dev API');
  await shot(page, '04-account-after-sign-up');
  await page.reload({ waitUntil: 'networkidle' });
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert((await text(page, 'account-email')) === fresh, 'hard refresh: still signed in on /auth');
  await byId(page, 'account-signout').click();
  await byId(page, 'auth-step-start').waitFor({ timeout: 15000 });

  // 3. Sign up again with the same email → "welcome back", sign in from there.
  await byId(page, 'auth-toggle-register').click();
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(fresh);
  await byId(page, 'auth-use-password').click();
  await byId(page, 'auth-name').fill('Same Person');
  await byId(page, 'auth-password').fill('Another!Passphrase9');
  await byId(page, 'auth-submit').click();
  await byId(page, 'auth-step-returning').waitFor({ timeout: 15000 });
  assert((await text(page, 'auth-title')) === 'Welcome back', 'existing email on sign-up → "Welcome back"');
  assert((await page.locator('body').innerText()).includes('already has an account') && await byId(page, 'auth-error').count() === 0, 'welcome back sentence, no error, never "email taken"');
  await shot(page, '05-welcome-back');
  await byId(page, 'auth-password').fill('Wrong!Passphrase1');
  await byId(page, 'auth-submit').click();
  await byId(page, 'auth-error').waitFor({ timeout: 15000 });
  assert((await text(page, 'auth-error')) === 'Invalid credentials', `wrong password: the server's own words ("${await text(page, 'auth-error')}")`);
  await shot(page, '06-wrong-password');
  await byId(page, 'auth-password').fill('Str0ng!Passphrase');
  await byId(page, 'auth-submit').click();
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert((await text(page, 'account-email')) === fresh, 'signed in from "welcome back"');
  await ctx.close();
}

// 4. Magic link: send, read the link from the dev mail log, open it, signed in; survives a hard refresh.
{
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/auth`, { waitUntil: 'networkidle' });
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(fresh);
  const before = mailCount(fresh);
  await byId(page, 'auth-magic-link').click();
  await byId(page, 'auth-sent').waitFor({ timeout: 15000 });
  assert((await text(page, 'auth-sent')) === `We emailed a sign-in link to ${fresh}. Open it on this device.`, 'magic link sent sentence');
  await shot(page, '07-magic-link-sent');
  const mail = await waitForMail(fresh, before);
  const link = (mail.match(/https?:\/\/[^\s"'<>]+\/auth\/magic-link\/[A-Za-z0-9_\-]+/) ?? [])[0];
  assert(!!link && link.startsWith(BASE), `the emailed link opens this web app (${link})`);
  await page.goto(link, { waitUntil: 'networkidle' });
  await byId(page, 'account-home').waitFor({ timeout: 20000 });
  assert((await text(page, 'account-email')) === fresh, 'opening the link signed in');
  assert(new URL(page.url()).pathname === '/auth', `landed on /auth (${page.url()})`);
  await shot(page, '08-magic-link-signed-in');
  await page.reload({ waitUntil: 'networkidle' });
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert(true, 'magic-link session survives a hard refresh');
  await page.goto(link, { waitUntil: 'networkidle' });
  await byId(page, 'magic-link-error').waitFor({ timeout: 15000 });
  assert((await text(page, 'magic-link-error-text')).length > 0, `a used link is refused in the server's words ("${await text(page, 'magic-link-error-text')}")`);
  await shot(page, '09-magic-link-used');
  await ctx.close();
}

// 5. 2FA: a new device signs in with a password, gets the emailed code step; wrong then right code; device remembered.
{
  const { ctx, page, apiCalls } = await newPage();
  await page.goto(`${BASE}/auth`, { waitUntil: 'networkidle' });
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(TWO_FA_EMAIL);
  await byId(page, 'auth-use-password').click();
  await byId(page, 'auth-password').fill(TWO_FA_PASSWORD);
  const before = mailCount(TWO_FA_EMAIL);
  await byId(page, 'auth-submit').click();
  await byId(page, 'tf-email').waitFor({ timeout: 15000 });
  assert((await text(page, 'auth-title')) === 'One more step', '2FA: "One more step"');
  assert((await text(page, 'tf-heading')).startsWith('We sent a code to t'), `2FA opens on the emailed code with the masked hint ("${await text(page, 'tf-heading')}")`);
  await shot(page, '10-2fa-code');
  const mail = await waitForMail(TWO_FA_EMAIL, before);
  const code = (mail.match(/<strong>(\d{6})<\/strong>/) ?? [])[1];
  assert(!!code, 'the security code arrived in the dev mail log');
  const wrong = code === '000000' ? '111111' : '000000';
  await byId(page, 'tf-code').fill(wrong);
  await byId(page, 'tf-continue').click();
  await byId(page, 'tf-error').waitFor({ timeout: 15000 });
  assert((await text(page, 'tf-error')).length > 0, `wrong code refused in the server's words ("${await text(page, 'tf-error')}")`);
  await shot(page, '11-2fa-wrong-code');
  await byId(page, 'tf-code').fill(code);
  await byId(page, 'tf-continue').click();
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert((await text(page, 'account-email')) === TWO_FA_EMAIL, '2FA: the emailed code signed in');
  assert((await text(page, 'account-security')).endsWith('On, by email code'), 'account shows the server summary: on, by email code');
  await shot(page, '12-2fa-signed-in-account');
  await byId(page, 'account-security').click();
  await byId(page, 'security-home').waitFor({ timeout: 5000 });
  await shot(page, '13-security-panel');
  await byId(page, 'security-done').click();
  await byId(page, 'account-signout').click();
  await byId(page, 'auth-step-start').waitFor({ timeout: 15000 });
  // Same device again: remembered (X-Trusted-Device), so no second step.
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(TWO_FA_EMAIL);
  await byId(page, 'auth-use-password').click();
  await byId(page, 'auth-password').fill(TWO_FA_PASSWORD);
  await byId(page, 'auth-submit').click();
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert(await byId(page, 'tf-email').count() === 0, 'same device signs in again without the code (remembered device)');
  assert(apiCalls.filter((c) => c === 'POST /api/2fa/verify').length === 2, 'exactly the two code submissions reached /api/2fa/verify');
  await ctx.close();
}

// 6. Manage account: delete the fresh account (30-day window), then a sign-in link → deleted → restore.
//    (Opening a link proved the inbox, so the server cleared the registrant's password: links from here on.)
async function signInByLink(page, email) {
  await page.goto(`${BASE}/auth`, { waitUntil: 'networkidle' });
  await byId(page, 'auth-continue-email').click();
  await byId(page, 'auth-email').fill(email);
  const before = mailCount(email);
  await byId(page, 'auth-magic-link').click();
  await byId(page, 'auth-sent').waitFor({ timeout: 15000 });
  const mail = await waitForMail(email, before);
  const link = (mail.match(/https?:\/\/[^\s"'<>]+\/auth\/magic-link\/[A-Za-z0-9_\-]+/) ?? [])[0];
  await page.goto(link, { waitUntil: 'networkidle' });
}
{
  const { ctx, page } = await newPage();
  await signInByLink(page, fresh);
  await byId(page, 'account-home').waitFor({ timeout: 20000 });
  await byId(page, 'account-delete-link').click();
  await byId(page, 'account-delete').waitFor({ timeout: 5000 });
  await shot(page, '14-delete-account');
  await byId(page, 'delete-submit').click(); // signed in minutes ago: no password needed (the server decides)
  await byId(page, 'auth-message').waitFor({ timeout: 15000 });
  assert((await text(page, 'auth-message')).startsWith('Your account is disabled.'), `deleted: disabled now, erased after the window ("${await text(page, 'auth-message')}")`);
  await shot(page, '15-deleted-signed-out');
  await signInByLink(page, fresh);
  await byId(page, 'auth-step-deleted').waitFor({ timeout: 20000 });
  assert((await text(page, 'auth-deleted')).startsWith('This account is scheduled for deletion on'), 'a sign-in link to a deleted account offers restoration');
  await shot(page, '16-restore-offer');
  await byId(page, 'auth-restore').click();
  await byId(page, 'account-home').waitFor({ timeout: 15000 });
  assert((await text(page, 'account-email')) === fresh, 'restored within the window, signed in');
  await shot(page, '17-restored-account');
  await ctx.close();
}

await browser.close();
assert(errors.length === 0, `no page errors (${errors.length})`);
console.log(failures ? `FAILED ${failures}` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
