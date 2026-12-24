/**
 * Two rules of the phones' page document that only a real layout shows, at three phone sizes:
 *  - a heading never stands alone at the foot of a page: at least two lines of its text are with it;
 *  - after a link opened the book at a place, a page turned by the app (volume key, slider) reports its own place.
 *
 *   HEADING_E2E_OUT=/tmp/h/lesson.html npx jest headingsDocument     (in packages/reader: writes the document)
 *   DOC=/tmp/h/lesson.html [ENGINE=chromium] node e2e/headings.spec.mjs
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire('/var/www/openshelf/package.json');
const playwright = require('playwright');
const browser = await playwright[process.env.ENGINE || 'chromium'].launch(process.env.EXECUTABLE ? { executablePath: process.env.EXECUTABLE } : {});
let failures = 0;
const assert = (ok, msg) => { console.log(`${ok ? 'ASSERT-OK ' : 'ASSERT-FAIL'} ${msg}`); if (!ok) failures += 1; };
for (const viewport of [{ width: 390, height: 664 }, { width: 360, height: 560 }, { width: 412, height: 780 }]) {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.addInitScript(() => { window.__msgs = []; window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) }; });
  await page.goto(pathToFileURL(process.env.DOC).href);
  await page.waitForFunction(() => window.engine && window.engine.count > 1);
  const alone = await page.evaluate(() => {
    const left = document.getElementById('column').getBoundingClientRect().left;
    const on = (r) => Math.floor((r.left - left + 1) / window.engine.width);
    return [...document.querySelectorAll('h3')].filter((h) => {
      const range = document.createRange();
      range.selectNodeContents(h.nextElementSibling);
      const lines = new Set([...range.getClientRects()].filter((r) => on(r) === on(h.getClientRects()[0])).map((r) => Math.round(r.top)));
      return lines.size < 2;
    }).map((h) => h.textContent);
  });
  assert(alone.length === 0, `${viewport.width}x${viewport.height}: headings without two lines of text: ${alone.join(', ') || 'none'}`);
  for (const [name, cmd] of [['volume key', { cmd: 'next' }], ['slider', { cmd: 'goToPct', pct: 90 }]]) {
    await page.evaluate((c) => { window.__apply({ cmd: 'goToAnchor', path: 'p1' }); window.__apply(c); }, cmd);
    await page.waitForTimeout(500);
    const last = await page.evaluate(() => [...window.__msgs].reverse().find((m) => m.type === 'page'));
    assert(last.page > 0 && last.anchor !== 'p1', `${viewport.width}x${viewport.height}: ${name} after a link reports page ${last.page} at ${last.anchor}`);
  }
}
await browser.close();
process.exit(failures ? 1 : 0);
