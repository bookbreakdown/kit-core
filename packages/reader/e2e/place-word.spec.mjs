/**
 * The exact place in a long plain-text chapter, in the real page document in Chromium: every page reports its first word,
 * goToWord lands on the page holding a word, and a larger text size or a rotation keeps it on screen. A whole percentage
 * of this chapter is many pages. Exits non-zero on any failure.
 *
 *   PLACE_E2E_OUT=/tmp/place/chapter.html npx jest placeWordDocument     (in packages/reader: writes the document)
 *   DOC=/tmp/place/chapter.html node e2e/place-word.spec.mjs
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const { chromium } = require('playwright');
const DOC = process.env.DOC || '/tmp/place/chapter.html';
const { large } = JSON.parse(readFileSync(`${DOC}.json`, 'utf8'));
let failures = 0;
const assert = (ok, message) => { console.log(`${ok ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${message}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
page.on('pageerror', (error) => { console.log('PAGE-ERROR', error.message); failures += 1; });
await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
await page.goto(pathToFileURL(DOC).href);
await page.waitForFunction(() => window.engine && window.engine.count > 1 && window.__msgs.some((m) => m.type === 'ready'));
const apply = async (cmd) => { await page.evaluate((c) => window.__apply(c), cmd); await sleep(700); };
const last = () => page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'page'));
/** Whether the nth word of the chapter is inside the visible page. */
const shown = (index) => page.evaluate((n) => {
  const box = document.getElementById('container').getBoundingClientRect();
  const walker = document.createTreeWalker(document.getElementById('column'), NodeFilter.SHOW_TEXT);
  let left = n;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = [...node.data.matchAll(/\S+/g)];
    if (left >= words.length) { left -= words.length; continue; }
    const range = document.createRange();
    range.setStart(node, words[left].index); range.setEnd(node, words[left].index + words[left][0].length);
    const r = range.getClientRects()[0];
    return r.left >= box.left - 1 && r.left < box.right;
  }
  return false;
}, index);

assert((await last()).word === 0, 'the first page reports word 0');
const count = await page.evaluate(() => window.engine.count);
assert(count > 300, `the chapter is ${count} pages`);
let before = -1;
for (const target of [1, 2, 3, 200, 201]) {
  await apply({ cmd: 'goTo', page: target });
  const m = await last();
  assert(m.page === target && Number.isInteger(m.word) && m.word > before && await shown(m.word), `page ${target} reports word ${m.word}, which is on it (${m.offsetPct}%)`);
  assert(!(await shown(m.word - 1)), `and word ${m.word - 1} is on the page before`);
  before = m.word;
}
const saved = (await last()).word;
await apply({ cmd: 'goTo', page: 0 });
await apply({ cmd: 'goToWord', word: saved });
assert((await last()).page === 201 && (await last()).word === saved, 'the saved word reopens its own page');
await apply({ cmd: 'setSettings', vars: large });
for (let i = 0; i < 20 && !(await shown(saved)); i += 1) await sleep(200); // The page slides; a long chapter draws slowly.
assert(await shown(saved) && (await last()).word === saved, 'a larger text size keeps the word on screen, and the place stays the same word');
await page.setViewportSize({ width: 700, height: 390 }); await sleep(1500);
assert(await shown(saved), 'a rotation keeps the word on screen');
await apply({ cmd: 'next' });
assert((await last()).word > saved, 'the next page is a new place');
const wide = await page.evaluate(() => { const pre = document.querySelector('#column pre'); return pre.scrollWidth > pre.clientWidth + 1; });
assert(!wide, 'a printed table wraps inside its page');
await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL OK');
process.exit(failures ? 1 : 0);
