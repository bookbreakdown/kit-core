/**
 * Progress sync, two browsers on one account (OA-SYNC), on the playground's web export against a DEV account server
 * (never production):
 *
 *   EXPO_PUBLIC_SYNC_API_BASE=http://127.0.0.1:8131 npx expo export --platform web --clear --output-dir <dir>   (apps/playground)
 *   npx serve -s <dir> -l tcp://127.0.0.1:4181                                                                   (background)
 *   SYNC_EMAIL=… SYNC_PASSWORD=… OUT=<shots dir> node e2e/sync.spec.mjs
 *
 * A and B are separate browser contexts (separate storage: two devices). A signs in, goes to Genesis 5:12 with the
 * reader's own "Go to", and plays the narration to part 2; nothing is pressed to "sync". B signs in to the same account
 * and opens the book: it must open on the page holding 5:12, and its narration must start where A paused.
 * Exits non-zero on any failed assertion.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const BASE = process.env.PLAYGROUND_URL || 'http://127.0.0.1:4181';
const API = process.env.SYNC_API_BASE || 'http://127.0.0.1:8131';
const EMAIL = process.env.SYNC_EMAIL || 'sync.dev@dev.test';
const PASSWORD = process.env.SYNC_PASSWORD || 'Str0ng!Passphrase';
const OUT = process.env.OUT || '/mnt/d/oa-sync/shots';
mkdirSync(OUT, { recursive: true });
if (/cleartexteditions\.com/.test(API + BASE)) { console.log('ASSERT-FAIL refusing to run against production'); process.exit(1); }

let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const t = (id) => `[data-testid="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString();

/** What the account server holds (read with a token of its own, as a third device would). */
let probeToken = null;
async function serverRecords() {
  probeToken ??= (await fetch(`${API}/api/login`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-App': 'ethiopiancanon' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, device_name: 'android:sync-spec-probe' }) }).then((r) => r.json())).token;
  const d = await fetch(`${API}/api/sync/progress`, { headers: { Accept: 'application/json', 'X-App': 'ethiopiancanon', Authorization: `Bearer ${probeToken}` } }).then((r) => r.json());
  if (!d.data) throw new Error(`probe read failed: ${JSON.stringify(d).slice(0, 200)}`);
  return Object.fromEntries(d.data.records.map((r) => [`${r.kind}|${r.key}`, r]));
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function device(name, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.log(`PAGE-ERROR ${name}`, e.message); failures += 1; });
  await page.goto(BASE + '/sync', { waitUntil: 'networkidle' });
  await page.locator(t('sync-email')).fill(EMAIL);
  await page.locator(t('sync-password')).fill(PASSWORD);
  await page.locator(t('sync-signin')).click();
  await page.locator(t('sync-demo')).waitFor({ timeout: 15000 });
  const frame = async () => {
    for (let i = 0; i < 200; i += 1) {
      const fs = page.frames().filter((f) => f !== page.mainFrame());
      const f = fs[fs.length - 1];
      if (f && await f.evaluate(() => !!(window.engine && window.engine.count > 0 && document.getElementById('column').textContent.length > 0)).catch(() => false)) return f;
      await sleep(50);
    }
    throw new Error(`${name}: reader frame never became ready`);
  };
  const verse = async (path) => (await frame()).evaluate((p) => {
    const el = document.querySelector(`sup[data-anchor="${p}"]`);
    if (!el) return { found: false, page: window.engine.page, count: window.engine.count, visible: false };
    const c = document.getElementById('container').getBoundingClientRect();
    const r = el.getClientRects()[0];
    return { found: true, page: window.engine.page, count: window.engine.count, visible: !!r && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1 };
  }, path);
  const tapCenter = async () => { const b = await page.locator(t('reader-host')).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(200); };
  return { name, context, page, frame, verse, tapCenter };
}

// --- device A: read to Genesis 5:12 with the reader's own Go to -----------------------------------------------------
console.log(`START ${stamp()}`);
const before = await serverRecords();
assert(!before['reading|ec-genesis'] && !before['listening|ec-genesis:narration'], 'the account starts with no synced place (fresh dev account)');

const A = await device('A');
await A.frame();
await A.tapCenter();
await A.page.locator(t('reader-goto-button')).click();
await A.page.locator(t('reader-goto-chapter-4')).click();
await A.page.locator(t('reader-goto-verse-5:12')).click();
await sleep(800);
const atA = await A.verse('5:12');
assert(atA.found && atA.visible && atA.page > 0, `A: Go to 5:12 lands on page ${atA.page + 1} of ${atA.count} of Genesis 5, verse 12 on screen`);
const placeA = (await A.page.locator(t('sync-place')).innerText()).trim();
await A.page.screenshot({ path: join(OUT, 'oa-sync-1-A-at-5-12.png') });

// The place reaches the server by itself (reader debounce 2 s + sync debounce 1.5 s); nothing is pressed.
let rec = null;
for (let i = 0; i < 40 && !rec; i += 1) { await sleep(500); rec = (await serverRecords())['reading|ec-genesis'] ?? null; }
assert(!!rec && rec.value.chapterIndex === 4 && rec.value.anchor?.editionRevisionId === 'ec:v1-brenton:gen' && rec.value.anchor?.path === '5:12',
  `A's place is on the account server without any sync button: ${JSON.stringify(rec?.value)} (A shows "${placeA}")`);

// --- device A: narration to part 2, then pause -----------------------------------------------------------------------
await A.page.locator(t('sync-load')).click();
await sleep(500);
await A.page.locator(t('sync-track2')).click();
await A.page.evaluate(() => { if (window.__syncAudio) window.__syncAudio.muted = true; }); // this headless box only advances muted audio
await A.page.locator(t('sync-play')).click();
await sleep(2600);
await A.page.locator(t('sync-pause')).click();
const listenA = (await A.page.locator(t('sync-listening')).innerText()).trim();
let lrec = null;
// Wait for the paused place (the track change itself was saved first, at 0 s).
for (let i = 0; i < 20; i += 1) { await sleep(500); lrec = (await serverRecords())['listening|ec-genesis:narration'] ?? null; if (lrec && lrec.value.positionSeconds >= 1) break; }
assert(!!lrec && lrec.value.trackIndex === 1 && lrec.value.positionSeconds >= 1, `A's listening place is on the server: ${JSON.stringify(lrec?.value)} (A shows ${listenA})`);
await A.page.screenshot({ path: join(OUT, 'oa-sync-2-A-paused-part-2.png') });

// --- device B: a fresh browser on the same account opens at 5:12 -----------------------------------------------------
const B = await device('B');
await B.frame();
await sleep(1200);
const atB = await B.verse('5:12');
assert(atB.found && atB.visible, `B opens Genesis on page ${atB.page + 1} of ${atB.count} of chapter 5 with verse 12 on screen (A was on page ${atA.page + 1})`);
assert(atB.page === atA.page, `B's page equals A's page (${atB.page + 1} = ${atA.page + 1}; same size screen)`);
const placeB = (await B.page.locator(t('sync-place')).innerText()).trim();
await sleep(4000);
const afterOpen = (await serverRecords())['reading|ec-genesis'];
assert(afterOpen.updated_at === rec.updated_at, `B opening the book does not re-stamp the place (updated_at ${afterOpen.updated_at} = ${rec.updated_at})`);
assert(placeB === placeA, `B reports the same anchor as A ("${placeB}")`);
await B.page.screenshot({ path: join(OUT, 'oa-sync-3-B-opens-at-5-12.png') });

// --- device C: a smaller phone (320×568) on the same account also opens on the page holding 5:12 -------------------
const C = await device('C', { width: 320, height: 568 });
await C.frame();
await sleep(1200);
const atC = await C.verse('5:12');
assert(atC.found && atC.visible, `C (320×568) opens on page ${atC.page + 1} of ${atC.count} of chapter 5 with verse 12 on screen`);
await C.page.screenshot({ path: join(OUT, 'oa-sync-3b-C-small-screen-at-5-12.png') });
await C.context.close();

// --- device B: narration starts where A paused ------------------------------------------------------------------------
await B.page.locator(t('sync-load')).click();
await sleep(1500);
const listenB = (await B.page.locator(t('sync-listening')).innerText()).trim();
const [bi, bs] = listenB.split(':').map(Number);
assert(bi === lrec.value.trackIndex && Math.abs(bs - lrec.value.positionSeconds) <= 1, `B's narration loads at part ${bi + 1}, ${bs}s (A paused at part ${lrec.value.trackIndex + 1}, ${lrec.value.positionSeconds}s)`);
const audioB = await B.page.evaluate(() => ({ src: window.__syncAudio?.src || '', t: window.__syncAudio?.currentTime || 0 }));
assert(/tone-b/.test(audioB.src) && Math.abs(audioB.t - lrec.value.positionSeconds) <= 1, `B's audio element is on part 2 at ${audioB.t.toFixed(1)}s`);
await B.page.screenshot({ path: join(OUT, 'oa-sync-4-B-narration-resumes.png') });

// --- last write wins the other way: B reads on to 5:28, A re-opens and follows ------------------------------------------
await B.tapCenter();
await B.page.locator(t('reader-goto-button')).click();
await B.page.locator(t('reader-goto-chapter-4')).click();
await B.page.locator(t('reader-goto-verse-5:28')).click();
await sleep(800);
const atB2 = await B.verse('5:28');
assert(atB2.visible, `B: Go to 5:28 lands on page ${atB2.page + 1} of ${atB2.count}, verse 28 on screen`);
let rec2 = null;
for (let i = 0; i < 40; i += 1) { await sleep(500); rec2 = (await serverRecords())['reading|ec-genesis'] ?? null; if (rec2 && rec2.value.anchor?.path !== rec.value.anchor?.path) break; }
assert(rec2 && rec2.updated_at > rec.updated_at && rec2.value.anchor?.path !== rec.value.anchor?.path, `B's later place replaced A's on the server: ${JSON.stringify(rec2?.value?.anchor)}`);
await A.page.reload({ waitUntil: 'networkidle' });
await A.page.locator(t('sync-demo')).waitFor({ timeout: 15000 });
await A.frame();
await sleep(1200);
const atA2 = await A.verse('5:28');
assert(atA2.visible, `A, reopened, follows B to the page with 5:28 (page ${atA2.page + 1} of ${atA2.count})`);
await A.page.screenshot({ path: join(OUT, 'oa-sync-5-A-follows-B.png') });

console.log(`END ${stamp()}`);
await browser.close();
console.log(failures ? `FAILED ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
