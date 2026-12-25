/**
 * Pictures and tables in the real page document in Chromium, at phone and tablet size: no picture is wider or taller than
 * the page or cut across two, a tap enlarges one without turning the page, and table rows have borders and stay whole.
 *
 *   PICTURES_E2E_OUT=/tmp/pictures/chapter.html npx jest picturesDocument     (in packages/reader: writes the document)
 *   DOC=/tmp/pictures/chapter.html SHOTS=/tmp/pictures node e2e/pictures.spec.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');
const DOC = process.env.DOC || '/tmp/pictures/chapter.html';
let failures = 0;
const assert = (ok, message) => { console.log(`${ok ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${message}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch();
for (const [name, viewport] of [['phone', { width: 390, height: 664 }], ['small phone', { width: 320, height: 480 }], ['tablet', { width: 1024, height: 768 }]]) {
  const page = await browser.newPage({ viewport, hasTouch: true });
  page.on('pageerror', (error) => { console.log('PAGE-ERROR', error.message); failures += 1; });
  await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
  await page.goto(pathToFileURL(DOC).href);
  await page.waitForFunction(() => window.engine && window.engine.count > 1);
  await sleep(500);
  const goTo = async (selector) => { await page.evaluate((s) => { const e = document.querySelector(s); const x = e.getBoundingClientRect().left - document.getElementById('column').getBoundingClientRect().left; window.__apply({ cmd: 'goTo', page: Math.floor((x + 1) / window.engine.width) }); }, selector); await sleep(500); };
  const facts = await page.evaluate(() => {
    const wide = window.engine.width; const left = document.getElementById('column').getBoundingClientRect().left;
    const pages = (e) => new Set([...e.getClientRects()].filter((r) => r.width && r.height).map((r) => Math.floor((r.left - left + 1) / wide))).size;
    const box = (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, pages: pages(e), ratio: r.width / r.height }; };
    return { wide, high: innerHeight, images: [...document.querySelectorAll('#column img')].map(box),
      rows: [...document.querySelectorAll('#column tr')].map(pages), border: getComputedStyle(document.querySelector('#column td')).borderTopWidth,
      runs: [...document.querySelectorAll('#column td, #column th')].filter((c) => { const r = c.getBoundingClientRect(); return (r.left - left) % wide + r.width > wide + 1; }).length };
  });
  const [map, plate, initial] = facts.images;
  assert(await page.evaluate(() => { document.documentElement.style.colorScheme = 'dark'; const c = getComputedStyle(document.querySelector('#column img')).backgroundColor; document.documentElement.style.colorScheme = ''; return c; }) === 'rgb(255, 255, 255)', `${name}: pictures lie on paper in a dark theme too`);
  assert(facts.images.every((i) => i.pages === 1 && i.w <= facts.wide && i.h < facts.high), `${name}: every picture is whole on one page ${JSON.stringify(facts.images.map((i) => [Math.round(i.w), Math.round(i.h)]))}`);
  assert(Math.abs(map.ratio - 2) < 0.05 && Math.abs(plate.ratio - 900 / 2600) < 0.02, `${name}: pictures keep their shape`);
  assert(initial.h < 60, `${name}: a first letter that is a picture stays in its line`);
  assert(facts.rows.every((n) => n === 1), `${name}: no table row is cut across pages`);
  assert(facts.border !== '0px' && facts.runs === 0, `${name}: cells have borders and none runs off the page`);
  await goTo('#column img');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(' ', '-')}-map.png` });
  const at = await page.evaluate(() => window.engine.page);
  const msgs = await page.evaluate(() => window.__msgs.length);
  const box = await page.locator('#column img').first().boundingBox();
  await page.touchscreen.tap(box.x + box.width * 0.9, box.y + box.height / 2); await sleep(400);
  const big = await page.evaluate(() => { const o = document.getElementById('picture'); return o && !o.hidden ? { w: o.querySelector('img').getBoundingClientRect().width, alt: o.querySelector('img').alt, scroll: o.scrollWidth > o.clientWidth } : null; });
  assert(big && big.w > box.width && big.alt === 'A wide map', `${name}: a tap enlarges the picture ${JSON.stringify(big)}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(' ', '-')}-enlarged.png` });
  await page.touchscreen.tap(viewport.width / 2, viewport.height / 2); await sleep(400);
  assert(await page.evaluate(() => document.getElementById('picture')?.hidden === true), `${name}: a tap closes it`);
  assert(at === await page.evaluate(() => window.engine.page) && !(await page.evaluate((n) => window.__msgs.slice(n).some((m) => m.type === 'tap' || m.type === 'edge'), msgs)), `${name}: neither tap turned the page or opened the menu`);
  await page.touchscreen.tap(viewport.width / 2, 8); await sleep(300);
  assert(await page.evaluate((n) => window.__msgs.slice(n).some((m) => m.type === 'tap'), msgs), `${name}: a tap on the text works as before`);
  await goTo('#column table');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(' ', '-')}-table.png` });
  // Pictures that arrive after the pages were counted: those with a known size leave room, the others move the text.
  const late = await page.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const html = document.getElementById('column').innerHTML;
    const sources = [...html.matchAll(/ src="([^"]*)"/g)].map((m) => m[1]);
    const right = window.engine.count;
    window.__apply({ cmd: 'setBody', bodyHtml: html.replace(/ src="[^"]*"/g, '') });
    const room = document.querySelectorAll('#column img')[1].getBoundingClientRect().height;
    document.querySelectorAll('#column img').forEach((img, i) => { img.src = sources[i]; });
    await wait(700);
    return { right, now: window.engine.count, room };
  });
  assert(late.now === late.right && late.room > 100, `${name}: pictures that load late leave no page out ${JSON.stringify(late)}`);
  await page.close();
}
// A page filled by a picture has no text to hold on to: counting the pages again must not turn one back in a long chapter.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
  await page.setContent('<body style="margin:0"><div id="c" style="width:390px;height:600px;overflow:hidden"><div></div></div></body>');
  const source = readFileSync(new URL('../../kit-core/page-engine/engine.js', import.meta.url), 'utf8').replace('export function', 'function');
  const places = await page.evaluate((code) => {
    const container = document.getElementById('c');
    container.firstElementChild.innerHTML = '<div style="height:600px;break-inside:avoid"></div>'.repeat(260);
    const engine = new Function(`${code}; return createPageEngine;`)()(container);
    engine.layout();
    const places = [151, 203, 259].map((n) => { engine.goTo(n); engine.relayoutKeepingPosition(); return [n, engine.page, engine.count]; });
    // The same when the words held on to have been drawn anew.
    const block = container.firstElementChild.children[151];
    block.innerHTML = '<p>Some words to hold on to.</p>'; engine.goTo(150); engine.goTo(151);
    block.innerHTML = '<p>Some words to hold on to.</p>'; engine.relayoutKeepingPosition();
    return [...places, [151, engine.page, engine.count]];
  }, source);
  assert(places.every(([n, at, count]) => n === at && count === 260), `long chapter: the page stays when the pages are counted again ${JSON.stringify(places)}`);
  await page.close();
}
await browser.close();
console.log(failures ? `FAILED ${failures}` : 'PASS');
process.exit(failures ? 1 : 0);
