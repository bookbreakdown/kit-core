/**
 * Annotations, block roles and holds in the real page document (one-app G3b), in Chromium at the EC phone size 390×664.
 * Exits non-zero on any failure.
 *
 *   ANNOTATIONS_E2E_OUT=<dir> npx jest annotationsDocument      (in packages/reader: writes the documents)
 *   DIR=<dir> OUT=<screenshots dir> node e2e/annotations.spec.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');

const DIR = process.env.DIR || '/tmp/g3b/doc';
const OUT = process.env.OUT || '/tmp/g3b/e2e';
mkdirSync(OUT, { recursive: true });
let failures = 0;
const assert = (cond, msg) => { console.log(`${cond ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
async function open(file) {
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.log('PAGE-ERROR', e.message); failures += 1; });
  await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
  await page.goto(pathToFileURL(join(DIR, file)).href);
  await page.waitForFunction(() => window.engine && window.__msgs.some((m) => m.type === 'ready'));
  await sleep(200);
  return page;
}
const apply = (page, cmd) => page.evaluate((c) => window.__apply(c), cmd);

// ---------------------------------------------------------------- 3b.1: note marks on EC Genesis 1's 2 real notes
{
  const fx = JSON.parse(readFileSync(join(DIR, 'genesis1.html.json'), 'utf8'));
  const page = await open('genesis1.html');
  const layout = () => page.evaluate(() => ({ count: window.engine.count, v27: (() => { const r = document.querySelector('sup[data-anchor="1:27"]').getClientRects()[0]; return [Math.round(r.left), Math.round(r.top)]; })(),
    text27: document.querySelector('p[data-path="1:27"]').textContent }));
  const before = await layout();
  await apply(page, { cmd: 'marks', marks: fx.marks });
  const marked = await page.evaluate(() => Object.fromEntries([...new Set([...document.querySelectorAll('span.an')].map((s) => s.dataset.note))]
    .map((id) => [id, [...document.querySelectorAll(`span.an[data-note="${id}"]`)].map((s) => s.textContent).join(' ')])));
  assert(marked['1'] === fx.quotes['1'], `note 1 marks "${marked['1']}" at 1:1 (server quote "${fx.quotes['1']}")`);
  assert(marked['2'] === fx.quotes['2'], `note 2 marks "${marked['2']}" at 1:27 (server quote "${fx.quotes['2']}")`);
  assert(await page.evaluate(() => !!document.querySelector('p[data-path="1:1"] span.an[data-note="1"]') && !!document.querySelector('p[data-path="1:27"] span.an[data-note="2"]')), 'each mark sits inside its anchored verse block');
  const after = await layout();
  assert(JSON.stringify(before) === JSON.stringify(after), `marking moves nothing: ${after.count} pages, verse 27 at ${after.v27} (before ${before.count}, ${before.v27}), text unchanged`);
  await page.screenshot({ path: join(OUT, 'onepl-g3b-1-mark-1-1.png') });

  await apply(page, { cmd: 'goToAnchor', path: '1:27' });
  await sleep(450);
  const pg = await page.evaluate(() => window.engine.page);
  const box = await page.evaluate(() => { const r = document.querySelector('span.an[data-note="2"]').getClientRects()[0]; return { x: r.left + r.width / 2, y: r.top + r.height / 2, onPage: r.left >= 0 && r.right <= window.innerWidth }; });
  assert(box.onPage, `go to 1:27: the mark for note 2 is on screen (page ${pg + 1})`);
  await page.screenshot({ path: join(OUT, 'onepl-g3b-2-mark-1-27.png') });
  const n0 = await page.evaluate(() => window.__msgs.length);
  await page.mouse.click(box.x, box.y);
  await sleep(400);
  const posted = await page.evaluate((n) => window.__msgs.slice(n), n0);
  assert(posted.some((m) => m.type === 'note' && m.id === '2'), `a tap on the mark posts the note: ${JSON.stringify(posted)}`);
  assert(!posted.some((m) => m.type === 'tap' || m.type === 'page') && (await page.evaluate(() => window.engine.page)) === pg, 'the tap is the note\'s: no page turn, no chrome toggle');
  // The mark is in the right third of the page width? A tap beside it in the same zone still turns the page as before.
  const n1 = await page.evaluate(() => window.__msgs.length);
  await page.mouse.click(370, 600);
  await sleep(450);
  const turned = await page.evaluate((n) => window.__msgs.slice(n), n1);
  assert(turned.some((m) => m.type === 'tap' && m.zone === 'right'), 'a tap on plain text in the right zone still turns the page');
  await apply(page, { cmd: 'goToAnchor', path: '1:27' });
  await sleep(450);

  // Read-along inside a mark: the spoken word "image" (word 7 of 1:27) is highlighted inside note 2's mark; redrawing marks keeps it.
  await apply(page, { cmd: 'follow', block: fx.blockOf27, frac: 0, word: 7 });
  const spoken = () => page.evaluate(() => { const w = document.querySelector('.ra-w'); return w ? { text: w.textContent, inMark: !!w.closest('span.an[data-note="2"]') } : null; });
  const s1 = await spoken();
  assert(s1 && s1.text === 'image' && s1.inMark, `read-along marks the spoken word inside the note mark: ${JSON.stringify(s1)}`);
  await apply(page, { cmd: 'marks', marks: fx.lockedMarks });
  const s2 = await spoken();
  assert(s2 && s2.text === 'image' && s2.inMark, `marks redrawn (note 2 now locked): the spoken word is still marked: ${JSON.stringify(s2)}`);
  assert(await page.evaluate(() => document.querySelector('span.an[data-note="2"]').dataset.state === 'locked' && getComputedStyle(document.querySelector('span.an[data-note="2"]')).textDecorationStyle === 'dashed'), 'a locked note is drawn with the locked mark (dashed)');
  await page.screenshot({ path: join(OUT, 'onepl-g3b-3-read-along-in-mark.png') });
  await apply(page, { cmd: 'follow', block: null });
  await apply(page, { cmd: 'marks', marks: [] });
  const cleared = await layout();
  assert(await page.evaluate(() => document.querySelectorAll('span.an').length) === 0 && cleared.text27 === before.text27, 'clearing the marks restores the text exactly');
  await page.close();
}

// ---------------------------------------------------------------- 3b.2: block roles and a hold, styled from the theme
{
  const fx = JSON.parse(readFileSync(join(DIR, 'roles.html.json'), 'utf8'));
  const page = await open('roles.html');
  const css = await page.evaluate(() => {
    const q = (sel) => getComputedStyle(document.querySelector(sel));
    const rgb = (hex) => { const d = document.createElement('i'); d.style.color = hex; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    return {
      prayer: [q('[data-role="prayer"]').fontStyle, q('[data-role="prayer"]').textAlign],
      reflection: [q('[data-role="reflection"]').color, q('[data-role="reflection"]').borderLeftColor, q('[data-role="reflection"]').borderLeftWidth],
      quote: [q('[data-role="quote"]').fontStyle, q('[data-role="quote"]').borderLeftColor],
      scripture: [q('[data-role="scripture"]').fontFamily, q('[data-role="scripture"]').paddingLeft],
      hold: [q('.hold').backgroundColor, q('.hold').borderTopStyle, q('.hold').borderTopColor, q('.hold').color],
      plain: [q('p[data-path="L4.5"]').fontStyle, q('p[data-path="L4.5"]').borderLeftWidth],
      want: { muted: rgb('var(--muted)'), orn: rgb('var(--orn)'), border: rgb('var(--border)'), surface: rgb('var(--surface)') },
    };
  });
  const w = css.want;
  assert(css.prayer[0] === 'italic' && css.prayer[1] === 'center', `prayer: italic, centred (${css.prayer})`);
  assert(css.reflection[0] === w.muted && css.reflection[1] === w.orn && css.reflection[2] === '2px', `reflection: muted text, ornament rule (${css.reflection})`);
  assert(css.quote[0] === 'italic' && css.quote[1] === w.border, `quote: italic, border rule (${css.quote})`);
  assert(/Georgia/.test(css.scripture[0]) && css.scripture[1] !== '0px', `scripture: the theme serif, inset (${css.scripture})`);
  assert(css.hold[0] === w.surface && css.hold[1] === 'dashed' && css.hold[2] === w.border && css.hold[3] === w.muted, `hold: surface panel, dashed border, muted text (${css.hold})`);
  assert(css.plain[0] === 'normal' && css.plain[1] === '0px', 'a block with no role is plain body text');
  await page.screenshot({ path: join(OUT, 'onepl-g3b-4-roles-and-hold.png') });
  await apply(page, { cmd: 'goToAnchor', path: '1:9' });
  await sleep(300);
  const last = await page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'page' || m.type === 'error'));
  assert(last && last.type === 'page' && last.anchor === 'L4', `"Go to" the held verse 1:9 lands on the hold's page (${JSON.stringify(last)})`);
  // Brightness: the dimmer darkens without a colour of its own (a brightness filter, same result as the old black overlay).
  await apply(page, { cmd: 'setSettings', vars: fx.dimmed });
  await sleep(200);
  const dim = await page.evaluate(() => getComputedStyle(document.getElementById('dim')).backdropFilter);
  assert(/brightness\(0\.5\)/.test(dim), `brightness 0.5 dims through a filter: ${dim}`);
  await page.screenshot({ path: join(OUT, 'onepl-g3b-5-dimmed.png') });
  await page.close();
}

await browser.close();
console.log(failures ? `FAILED: ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
