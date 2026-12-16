// Chromium probe of both exported CTE apps. Requires the OpenShelf Playwright install.
// node apps/cte/tests/provider-browser.mjs <OpenShelf checkout> <web export root> <providers.json>
// No users or tokens. Fixture requests stay local, provider SDKs use their registered origins.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [checkout, exportsRoot, configFile] = process.argv.slice(2);
const { chromium } = createRequire(path.resolve(checkout, 'package.json'))('playwright');
const ids = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const browser = await chromium.launch();
try {
  for (const [app, domain, key] of [
    ['ethiopiancanon', 'app.ethiopiancanon.com', 'EC'],
    ['aquinas', 'app.learnaquinas.com', 'AQ'],
  ]) {
    const origin = 'https://' + domain;
    const root = path.resolve(exportsRoot, app);
    for (const provider of ['google', 'apple']) {
      const id = randomBytes(24).toString('hex');
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.name));
      await page.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin !== origin) {
          const allowed = ['accounts.google.com', 'appleid.cdn-apple.com', 'appleid.apple.com', 'www.gstatic.com', 'ssl.gstatic.com'];
          return u.protocol === 'https:' && allowed.includes(u.hostname) ? route.continue() : route.abort();
        }
        if (u.pathname === '/api/app/config') return route.fulfill({ json: { data: {
          google: { web_client_id: ids[key + '_GOOGLE_WEB_CLIENT_ID'] },
          apple: { service_id: ids[key + '_APPLE_SERVICE_ID'] },
        } } });
        if (u.pathname === '/api/auth/provider-handoff/' + id + '/details') {
          return route.fulfill({ json: { provider, nonce: randomBytes(32).toString('hex') } });
        }
        const file = path.resolve(root, u.pathname === '/account' ? 'index.html' : '.' + u.pathname);
        return file.startsWith(root + path.sep) && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
      });
      const google = provider === 'google' && page.waitForResponse(r => r.url().startsWith('https://accounts.google.com/gsi/button?'));
      await page.goto(origin + '/account?provider_handoff=' + id, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('auth-' + provider).waitFor({ timeout: 15000 });
      if (google) {
        const response = await google;
        assert.equal(response.request().headers().referer, origin + '/', 'Only the app origin may go to Google');
        assert.equal(response.status(), 200, 'Google must accept the app origin');
        await page.getByTestId('auth-google').frameLocator('iframe').getByText('Continue with Google').first().waitFor({ timeout: 15000 });
        console.log(app, 'Google accepted the origin and rendered Continue with Google.');
      } else {
        await page.waitForFunction(() => !!window.AppleID?.auth, null, { timeout: 15000 });
        console.log(app, 'Apple SDK loaded and the Apple option rendered.');
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
