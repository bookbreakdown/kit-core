/**
 * Course lessons in the real page document (one-app G3d, chunk 3d.1), in Chromium at the EC phone size 390×664:
 *   EC Foundation lesson 1: Go to "Check yourself"; each answer is covered by "Show answer"; a click on the cover uncovers
 *     that answer only, keeps it on screen and is not a page-turn or chrome tap; read-along reaching answer 2 uncovers it.
 *   Learn Aquinas Angels lesson 1: the review questions; one click uncovers an answer; sources and readings follow.
 *   Learn Aquinas Angels lesson 2 (locked): the title and the server's notice, drawn in the hold style.
 * Exits non-zero on any failure.
 *
 *   COURSES_E2E_OUT=<dir> npx jest coursesDocument      (in packages/reader: writes the documents)
 *   DIR=<dir> OUT=<screenshots dir> node e2e/courses.spec.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const DIR = process.env.DIR || '/tmp/g3d/doc';
const OUT = process.env.OUT || '/tmp/g3d/e2e';
mkdirSync(OUT, { recursive: true });
const theme = JSON.parse(readFileSync(join(DIR, 'theme.json'), 'utf8'));
const paths = JSON.parse(readFileSync(join(DIR, 'paths.json'), 'utf8'));
let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${(n & 255)})`; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 664 } });

async function open(name) {
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.log('PAGE-ERROR', e.message); failures += 1; });
  await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
  await page.goto(pathToFileURL(join(DIR, name)).href);
  await page.waitForFunction(() => window.engine && window.engine.count >= 1 && window.__msgs.some((m) => m.type === 'ready'));
  await sleep(200);
  return page;
}
const state = (page, path) => page.evaluate((p) => {
  const el = document.querySelector(`#column > [data-path="${p}"]`);
  if (!el) return { found: false };
  const c = document.getElementById('container').getBoundingClientRect();
  const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const on = rects.some((r) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1);
  const cs = getComputedStyle(el);
  const before = getComputedStyle(el, '::before');
  return { found: true, on, shown: el.classList.contains('shown'), fontSize: parseFloat(cs.fontSize), display: cs.display, cover: before.content,
    coverColor: before.color, background: cs.backgroundColor, text: el.textContent, page: window.engine.page, count: window.engine.count,
    box: rects[0] ? { x: rects[0].left + rects[0].width / 2, y: rects[0].top + rects[0].height / 2 } : null };
}, path);
const msgs = (page) => page.evaluate(() => window.__msgs);
async function clickAt(page, box) { await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.up(); await sleep(450); }

// 1. EC Foundation lesson 1.
const ec = await open('ec-foundation-1.html');
await ec.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: 'L1.18' }));
await sleep(450);
const head = await state(ec, 'L1.18');
assert(head.on && head.page > 0, `EC: Go to "Check yourself" shows that section (page ${head.page + 1} of ${head.count})`);
await ec.screenshot({ path: join(OUT, 'onepl-g3d-0-ec-check-yourself.png') });
// When question 1 does not fit with its answer's cover, it moves to the next page with it: turn there, as the reader would.
let q1 = await state(ec, 'L1.19');
let a1 = await state(ec, 'L1.23');
if (!a1.on) { await ec.evaluate(() => window.engine.next()); await sleep(450); q1 = await state(ec, 'L1.19'); a1 = await state(ec, 'L1.23'); }
assert(q1.on && a1.on && q1.page === a1.page, `EC: question 1 and its covered answer are on the same page (page ${q1.page + 1})`);
const a2 = await state(ec, 'L1.24');
assert(a1.on && !a1.shown && a1.fontSize === 0 && a1.cover === '"Show answer"', `EC: answer 1 is covered by "Show answer" (font-size ${a1.fontSize}, cover ${a1.cover})`);
assert(a1.background === rgb(theme.colors.surface) && a1.coverColor === rgb(theme.colors.accent), `EC: the cover is drawn from the theme (background ${a1.background} = surface, label ${a1.coverColor} = accent)`);
assert(a2.found && !a2.shown && a2.fontSize === 0, 'EC: answer 2 is covered too');
await ec.screenshot({ path: join(OUT, 'onepl-g3d-1-ec-check-yourself-covered.png') });
const before = (await msgs(ec)).length;
const pageBefore = a1.page;
await clickAt(ec, a1.box);
const a1After = await state(ec, 'L1.23');
const after = (await msgs(ec)).slice(before);
assert(a1After.shown && a1After.fontSize > 0 && a1After.on, `EC: one click uncovers answer 1 and keeps it on screen (font-size ${a1After.fontSize}, page ${a1After.page + 1} of ${a1After.count})`);
assert(/^Which books are included, which source or textual form each English book follows/.test(a1After.text), 'EC: it is the real answer 1');
assert(after.some((m) => m.type === 'reveal' && m.path === 'L1.23' && m.user === true), `EC: the page reports {reveal L1.23, user} (${JSON.stringify(after.filter((m) => m.type !== 'page'))})`);
assert(!after.some((m) => m.type === 'tap') && a1After.page === pageBefore, `EC: the click is not a tap zone (no tap message; page stays ${pageBefore + 1})`);
const a2Still = await state(ec, 'L1.24');
assert(!a2Still.shown, 'EC: answer 2 stays covered (each answer is its own reveal)');
await ec.screenshot({ path: join(OUT, 'onepl-g3d-2-ec-answer-1-revealed.png') });
// Read-along reaches answer 2: the page follows that block, uncovering it first.
const before2 = (await msgs(ec)).length;
const block = paths['ec-foundation-1.html'].indexOf('L1.24');
await ec.evaluate((b) => window.__apply({ cmd: 'follow', block: b, frac: 0 }), block);
await sleep(450);
const a2Follow = await state(ec, 'L1.24');
const after2 = (await msgs(ec)).slice(before2);
assert(a2Follow.shown && a2Follow.fontSize > 0 && a2Follow.on, `EC: read-along on answer 2 uncovers it and it is on screen (block ${block})`);
assert(after2.some((m) => m.type === 'reveal' && m.path === 'L1.24' && m.user === false), 'EC: the page reports {reveal L1.24, user:false}');

// Review: the host restores answer 3 by command while a place is held by goToAnchor; the held place stays on screen
// after the page grows, and the reveal is reported as not the reader's.
const ec2 = await open('ec-foundation-1.html');
await ec2.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: 'L1.src3' }));
await sleep(450);
const heldBefore = await state(ec2, 'L1.src3');
const before3 = (await msgs(ec2)).length;
await ec2.evaluate(() => { window.__apply({ cmd: 'reveal', path: 'L1.23' }); window.__apply({ cmd: 'reveal', path: 'L1.24' }); window.__apply({ cmd: 'reveal', path: 'L1.25' }); });
await sleep(450);
const heldAfter = await state(ec2, 'L1.src3');
const a3 = await state(ec2, 'L1.25');
const after3 = (await msgs(ec2)).slice(before3).filter((m) => m.type === 'reveal');
assert(a3.shown && heldBefore.on && heldAfter.on, `EC: host reveal of answers 1–3 keeps the held source 3 on screen (page ${heldBefore.page + 1} → ${heldAfter.page + 1} of ${heldAfter.count})`);
assert(after3.length === 3 && after3.every((m) => m.user === false), `EC: three reveals reported, none the reader's (${JSON.stringify(after3)})`);

// 2. Learn Aquinas Angels lesson 1.
const aq = await open('aq-angels-1.html');
await aq.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: 'L1.questions' }));
await sleep(450);
const aq2 = await state(aq, 'L1.q2.a1');
const aqQ2 = await state(aq, 'L1.q2');
assert(aqQ2.found && /^2\. If an angel has no matter/.test(aqQ2.text), 'Aquinas: review question 2 is the real one');
let aqBox = aq2;
if (!aq2.on) { await aq.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: 'L1.q2' })); await sleep(450); aqBox = await state(aq, 'L1.q2.a1'); }
assert(aqBox.on && !aqBox.shown && aqBox.cover === '"Show answer"', `Aquinas: answer 2 is covered and on screen (page ${aqBox.page + 1} of ${aqBox.count})`);
await aq.screenshot({ path: join(OUT, 'onepl-g3d-3-aquinas-questions-covered.png') });
await clickAt(aq, aqBox.box);
const aq2After = await state(aq, 'L1.q2.a1');
assert(aq2After.shown && aq2After.on && aq2After.text.length > 80, `Aquinas: one click uncovers answer 2 (${aq2After.text.slice(0, 60)}…)`);
await aq.screenshot({ path: join(OUT, 'onepl-g3d-4-aquinas-answer-2-revealed.png') });
await aq.evaluate(() => window.__apply({ cmd: 'goToAnchor', path: 'L1.readings' }));
await sleep(450);
const rd = await state(aq, 'L1.rd1');
assert(rd.on && /ST I, q\. 50, a\. 1: Whether an angel is altogether incorporeal\?/.test(rd.text), 'Aquinas: the readings list the Summa articles');
await aq.screenshot({ path: join(OUT, 'onepl-g3d-5-aquinas-readings.png') });

// 3. Learn Aquinas Angels lesson 2: locked.
const l2 = await open('aq-angels-2.html');
const notice = await state(l2, 'L2.rest');
assert(notice.on && notice.text === 'Included with Learn Thomas Aquinas' && notice.background === rgb(theme.colors.surface), 'Aquinas lesson 2: the server\'s locked notice, in the hold style');
await l2.screenshot({ path: join(OUT, 'onepl-g3d-6-aquinas-lesson-2-locked.png') });

await browser.close();
console.log(failures ? `FAILURES: ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
