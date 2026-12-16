/**
 * Structural anchors in the real page document (one-app G3a, chunk 3a.2), in Chromium at the EC phone size 390×664:
 * EC Genesis 1 (Brenton, the real text) paginated by the page engine; `goToAnchor('1:26')` lands on the page holding
 * verse 26, and a relayout (a larger text size, then a rotation) keeps verse 26 on screen. Exits non-zero on any failure.
 *
 *   ANCHOR_E2E_OUT=/tmp/g3a/genesis1.html npx jest anchorsDocument     (in packages/reader: writes the document)
 *   DOC=/tmp/g3a/genesis1.html OUT=<screenshots dir> node e2e/anchors.spec.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const DOC = process.env.DOC || '/tmp/g3a/genesis1.html';
const OUT = process.env.OUT || '/tmp/g3a';
mkdirSync(OUT, { recursive: true });
const { large } = JSON.parse(readFileSync(`${DOC}.json`, 'utf8'));
let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
const page = await context.newPage();
page.on('pageerror', (e) => { console.log('PAGE-ERROR', e.message); failures += 1; });
// The document posts to a WebView bridge when there is one: collect every message it sends the app.
await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
await page.goto(pathToFileURL(DOC).href);
await page.waitForFunction(() => window.engine && window.engine.count > 1 && window.__msgs.some((m) => m.type === 'ready'));
await sleep(200);

/** Where verse `path` is: its page, and whether its number is inside the visible page. */
const verse = (path) => page.evaluate((p) => {
  const el = document.querySelector(`sup[data-anchor="${p}"]`);
  const c = document.getElementById('container').getBoundingClientRect();
  const r = el.getClientRects()[0];
  return { page: window.engine.page, count: window.engine.count, visible: !!r && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1 };
}, path);
const lastPage = () => page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'page'));
const apply = (cmd) => page.evaluate((c) => window.__apply(c), cmd);

const start = await verse('1:26');
assert(start.page === 0 && !start.visible && start.count > 2, `Genesis 1 lays out in ${start.count} pages; verse 26 is not on page 1`);
assert(await page.evaluate(() => document.querySelectorAll('sup.v[data-anchor]').length) === 31, '31 verse numbers drawn');

// A turn reports its anchor while the CSS transition still shows the previous column.
// Restoring that anchor must land on the page we turned to, including after a second turn.
for (let step = 1; step <= 2; step++) {
  await apply({ cmd: 'next' });
  await sleep(400);
  const saved = await lastPage();
  assert(saved.page === step && !!saved.anchor, `page ${step} reports a place during the turn`);
}
const place = await lastPage();
await apply({ cmd: 'goTo', page: 0 });
await apply({ cmd: 'goToAnchor', path: place.anchor });
await sleep(400);
const resumed = await lastPage();
assert(resumed.page === place.page, `resume ${place.anchor} restores page ${place.page}, got ${resumed.page}`);

await apply({ cmd: 'goToAnchor', path: '1:26' });
await sleep(450);
const at = await verse('1:26');
const msg = await lastPage();
assert(at.visible && at.page > 0, `goToAnchor('1:26') lands on page ${at.page + 1} of ${at.count}, verse 26's number visible`);
const holds = await page.evaluate(() => {
  const el = document.querySelector('p[data-path="1:26"]');
  const c = document.getElementById('container').getBoundingClientRect();
  return [...el.getClientRects()].some((r) => r.left >= c.left - 1 && r.right <= c.right + 1);
});
assert(holds, 'the page holding verse 26 shows the verse block');
assert(msg && msg.page === at.page && msg.user === false && typeof msg.anchor === 'string', `page message: page ${msg?.page}, user ${msg?.user}, anchor ${msg?.anchor}`);
await page.screenshot({ path: join(OUT, 'onepl-g3a-1-goto-1-26.png') });

// Relayout: a larger text size. Pagination changes; verse 26 stays on screen.
await apply({ cmd: 'setSettings', vars: large });
await sleep(450);
const big = await verse('1:26');
assert(big.count > at.count, `larger text: ${at.count} → ${big.count} pages`);
assert(big.visible, `after the relayout verse 26 is still on screen (page ${big.page + 1} of ${big.count})`);
await page.screenshot({ path: join(OUT, 'onepl-g3a-2-relayout-larger-text.png') });

// Relayout by the window: rotate to landscape and back.
await page.setViewportSize({ width: 664, height: 390 });
await sleep(800);
const wide = await verse('1:26');
assert(wide.visible, `landscape 664×390: verse 26 on screen (page ${wide.page + 1} of ${wide.count})`);
await page.screenshot({ path: join(OUT, 'onepl-g3a-3-landscape.png') });
await page.setViewportSize({ width: 390, height: 664 });
await sleep(800);
const back = await verse('1:26');
assert(back.visible, `portrait again: verse 26 on screen (page ${back.page + 1} of ${back.count})`);

// The reader turning away ends the hold: the next relayout keeps the reading place, not verse 26.
await page.mouse.move(200, 300); await page.mouse.down(); await page.mouse.up();
await apply({ cmd: 'next' });
await sleep(400);
const turned = await verse('1:26');
assert(turned.page === back.page + 1 || turned.page === back.count - 1, `a page turn moves on (page ${turned.page + 1})`);
// Move one more page so changing the line spacing cannot itself reflow verse 26
// onto the current page. A held anchor would still pull us back to its page.
await apply({ cmd: 'next' });
await sleep(400);
const away = await verse('1:26');
assert(!away.visible && away.page > turned.page, 'moved beyond the neighboring page before relayout');
await apply({ cmd: 'setSettings', vars: large.replace(/--leading: [\d.]+/, '--leading: 1.9') });
await sleep(450);
const released = await verse('1:26');
assert(!released.visible && released.page >= turned.page, `after turning away, a relayout keeps the reading place, not verse 26 (page ${released.page + 1} of ${released.count}, verse 26 visible: ${released.visible})`);

// An anchor the text does not have is reported, never thrown.
await apply({ cmd: 'goToAnchor', path: '1:99' });
await sleep(100);
const err = await page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'error'));
assert(err && /anchor not found: 1:99/.test(err.message), 'unknown anchor → error message, page unchanged');

await browser.close();
console.log(failures ? `FAILED ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
