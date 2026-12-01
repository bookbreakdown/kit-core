/**
 * Driven read-along journey (one-app G2, chunk 2.2) on the playground's web export: EC Genesis 1 (Brenton) in the
 * paged reader, the real narration and its word timings. The reader follows by itself: the spoken word is marked and
 * the page turns when the narration passes the page end; a page turn of the reader's own shows "Back to narration".
 *
 *   npx expo export --platform web --output-dir <dist>     (in apps/playground)
 *   cp <Genesis 1 mp3> <dist>/ec-genesis-1.mp3              (the narration; never committed)
 *   npx serve -s <dist> -l 4173                             (background)
 *   OUT=<dir for screenshots and video> node e2e/read-along.spec.mjs
 *
 * Exits non-zero on any failed assertion.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const BASE = process.env.PLAYGROUND_URL || 'http://127.0.0.1:4173';
const OUT = process.env.OUT || '/tmp/read-along-e2e';
mkdirSync(OUT, { recursive: true });
let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const t = (id) => `[data-testid="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString();

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, recordVideo: { dir: OUT, size: { width: 390, height: 700 } } });
const page = await context.newPage();
page.on('pageerror', (e) => { console.log('PAGE-ERROR', e.message); failures += 1; });
// Every message the reader's page document posts to the app (engine page turns among them).
await page.addInitScript(() => {
  window.__msgs = [];
  window.addEventListener('message', (e) => { try { const m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; if (m && m.type) window.__msgs.push({ ...m, at: Date.now() }); } catch {} });
});

async function frame() {
  for (let i = 0; i < 200; i += 1) {
    const frames = page.frames().filter((f) => f !== page.mainFrame());
    const f = frames[frames.length - 1];
    if (f) {
      const ok = await f.evaluate(() => !!(window.engine && window.engine.count > 0 && document.getElementById('column').textContent.length > 0)).catch(() => false);
      if (ok) return f;
    }
    await sleep(50);
  }
  throw new Error('reader frame never became ready');
}
/** The marked word, its text, and whether it lies inside the visible page. */
const marked = (f) => f.evaluate(() => {
  const w = document.querySelector('.ra-w');
  if (!w) return null;
  const c = document.getElementById('container').getBoundingClientRect();
  const r = w.getClientRects()[0];
  return { text: w.textContent, visible: !!r && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1, page: window.engine.page, count: window.engine.count };
});

await page.goto(`${BASE}/read-along`, { waitUntil: 'networkidle' });
await page.waitForSelector(t('read-along-demo'));
let f = await frame();
const count = await f.evaluate(() => window.engine.count);
console.log(stamp(), `Genesis 1 paginates into ${count} pages at 390x700`);
assert(count >= 2, `Genesis 1 spans more than one page (${count})`);
assert(await f.evaluate(() => window.engine.page) === 0, 'reading starts on page 0');
await page.screenshot({ path: join(OUT, 'onepl-g2-0-before-play.png') });

await page.click(t('demo-play'));
await page.click(t('demo-rate-2x'));
// The narration starts with the spoken heading ("Chapter One"), then verse 1.
let m = null;
for (let i = 0; i < 100 && !(m = await marked(f)); i += 1) await sleep(100);
assert(!!m, `a word is marked once the narration plays (${m && m.text})`);
assert(!!m && m.visible, 'the marked word is on the visible page');
await sleep(2500);
const m2 = await marked(f);
assert(!!m2 && m2.text !== m.text, `the mark moves word by word ("${m && m.text}" → "${m2 && m2.text}")`);
await page.screenshot({ path: join(OUT, 'onepl-g2-1-reading-page0.png') });

// Wait for the narration to pass the end of page 0: the page turns by itself.
const t0 = Date.now();
let turned = null;
let lastShot = 0;
let shots = 0;
while (Date.now() - t0 < 150000) {
  const now = await f.evaluate(() => window.engine.page);
  if (now >= 1) { turned = now; break; }
  if (Date.now() - lastShot > 4000) { lastShot = Date.now(); await page.screenshot({ path: join(OUT, `onepl-g2-frame-${String(shots++).padStart(2, '0')}.png`) }); }
  await sleep(100);
}
assert(turned !== null, `the page turned by itself during playback (to page ${turned}) after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const msgs = await page.evaluate(() => window.__msgs.filter((x) => x.type === 'page'));
const auto = msgs.filter((x) => x.page >= 1 && x.user === false);
assert(auto.length >= 1, `the engine reported the turn as a page message with user:false (${JSON.stringify(auto[0])})`);
assert(!msgs.some((x) => x.user === true), 'no page message came from the reader (user:true) before this point');
await sleep(400);
const m3 = await marked(f);
assert(!!m3 && m3.visible && m3.page === turned, `after the turn the spoken word "${m3 && m3.text}" is on the new visible page`);
assert((await page.locator(t('reader-back-to-narration')).count()) === 0, 'no "Back to narration" while following');
await page.screenshot({ path: join(OUT, 'onepl-g2-2-turned-page1.png') });

// The reader turns a page themselves: following pauses and "Back to narration" appears.
await page.keyboard.press('ArrowRight');
await page.waitForSelector(t('reader-back-to-narration'), { timeout: 5000 }).catch(() => {});
assert((await page.locator(t('reader-back-to-narration')).count()) === 1, 'a page turn of the reader\'s own shows "Back to narration"');
const away = await f.evaluate(() => window.engine.page);
await sleep(1500);
assert(await f.evaluate(() => window.engine.page) === away, `while suspended the page stays where the reader put it (page ${away})`);
await page.screenshot({ path: join(OUT, 'onepl-g2-3-back-to-narration.png') });

await page.click(t('reader-back-to-narration'));
await sleep(600);
const m4 = await marked(f);
assert((await page.locator(t('reader-back-to-narration')).count()) === 0, 'the button goes once following resumes');
assert(!!m4 && m4.visible, `back on the narration's page with the spoken word "${m4 && m4.text}" marked (page ${m4 && m4.page})`);
await page.screenshot({ path: join(OUT, 'onepl-g2-4-resumed.png') });

await page.click(t('demo-play')); // pause
const video = page.video();
await context.close();
await browser.close();
if (video) console.log('VIDEO', await video.path());
console.log(failures === 0 ? 'READ-ALONG JOURNEY: ALL PASS' : `READ-ALONG JOURNEY: ${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
