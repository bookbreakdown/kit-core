/**
 * Editions in the real page document (one-app G3c, chunk 3c.1), in Chromium at the EC phone size 390×664. The reader's
 * switch sends `goToAnchor` to the other edition's page; this checks where that lands on the real EC Genesis text:
 *   Brenton Genesis 5, goToAnchor('5:12') → verse 12 on screen;
 *   the summarized version, goToAnchor('5') (the enclosing place the reader carries) → the section retelling Genesis 5 on screen;
 *   Brenton beside the KJV, goToAnchor('5:12') → Brenton 5:12 and the KJV 5:12 under it, drawn with the theme's tokens.
 * Exits non-zero on any failure.
 *
 *   EDITIONS_E2E_OUT=<dir> npx jest editionsDocument      (in packages/reader: writes the documents)
 *   DIR=<dir> OUT=<screenshots dir> node e2e/editions.spec.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const DIR = process.env.DIR || '/tmp/g3c/doc';
const OUT = process.env.OUT || '/tmp/g3c/e2e';
mkdirSync(OUT, { recursive: true });
const theme = JSON.parse(readFileSync(join(DIR, 'theme.json'), 'utf8'));
let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 664 } });

async function open(name) {
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.log('PAGE-ERROR', e.message); failures += 1; });
  await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
  await page.goto(pathToFileURL(join(DIR, name)).href);
  await page.waitForFunction(() => window.engine && window.engine.count > 1 && window.__msgs.some((m) => m.type === 'ready'));
  await sleep(200);
  return page;
}
const visible = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { found: false };
  const c = document.getElementById('container').getBoundingClientRect();
  const on = [...el.getClientRects()].some((r) => r.width > 0 && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1);
  return { found: true, on, page: window.engine.page, count: window.engine.count };
}, selector);
const lastPage = (page) => page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'page'));

// 1. Brenton Genesis 5: the place before the switch.
const b = await open('brenton-5.html');
await b.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: '5:12' }));
await sleep(450);
const v12 = await visible(b, 'sup[data-anchor="5:12"]');
assert(v12.on && v12.page > 0, `Brenton: goToAnchor('5:12') shows verse 12 (page ${v12.page + 1} of ${v12.count})`);
await b.screenshot({ path: join(OUT, 'onepl-g3c-1-brenton-5-12.png') });

// 2. The summarized version opened at the carried place: the section for chapter 5.
const s = await open('summary.html');
const before = await visible(s, 'p[data-path="5"]');
assert(before.found && !before.on, `summary: section 5 is not on the first page (${before.count} pages)`);
await s.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: '5' }));
await sleep(450);
const s5 = await visible(s, 'p[data-path="5"]');
const s5text = await s.evaluate(() => document.querySelector('p[data-path="5"]').textContent);
assert(s5.on && s5.page > 0, `summary: goToAnchor('5') shows the section for Genesis 5 (page ${s5.page + 1} of ${s5.count})`);
assert(/A family line runs from Adam to Noe\./.test(s5text), 'summary: that section is the real retelling of Genesis 5');
const msg = await lastPage(s);
assert(msg && msg.page === s5.page && msg.user === false, `summary: the page reports page ${msg?.page + 1}, anchor ${msg?.anchor} (the reader holds "5:12" to carry back)`);
await s.screenshot({ path: join(OUT, 'onepl-g3c-2-summary-section-5.png') });

// 3. Brenton beside the KJV.
const p = await open('parallel-5.html');
await p.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: '5:12' }));
await sleep(450);
const pv = await visible(p, 'p[data-path="5:12"]');
const pair = await p.evaluate(() => {
  const el = document.querySelector('p[data-path="5:12"]');
  const next = el.nextElementSibling;
  const cs = getComputedStyle(next);
  return { role: next.getAttribute('data-role'), text: next.textContent, color: cs.color, border: cs.borderLeftColor, borderStyle: cs.borderLeftStyle, font: cs.fontFamily };
});
assert(pv.on, `parallel: goToAnchor('5:12') shows Brenton 5:12 (page ${pv.page + 1} of ${pv.count})`);
assert(pair.role === 'parallel' && pair.text === 'And Cainan lived seventy years, and begat Mahalaleel:', `parallel: the KJV 5:12 follows it with role ${pair.role}`);
assert(pair.color === rgb(theme.colors.muted) && pair.border === rgb(theme.colors.border) && pair.borderStyle === 'dashed' && /system-ui/.test(pair.font),
  `parallel: drawn from the theme's tokens only (color ${pair.color} = muted, border ${pair.border} ${pair.borderStyle} = border, font ${pair.font})`);
await p.screenshot({ path: join(OUT, 'onepl-g3c-3-parallel-5-12.png') });

await browser.close();
console.log(failures ? `FAILURES: ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
