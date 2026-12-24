const assert = require('node:assert/strict');
const test = require('node:test');
const { countOpenings, earlyFetch, reloadOnAccountChange, sharedReaderPage, websiteReader } = require('../src/webReader.ts');

function site(path) {
  const store = new Map();
  const url = new URL(path, 'https://site.invalid');
  const went = [];
  const listeners = [];
  return { went, listeners, store,
    location: { pathname: url.pathname, search: url.search, assign: (to) => went.push(to), reload: () => went.push('reload') },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k), setItem: (k, v) => store.set(k, v) },
    addEventListener: (type, fn) => listeners.push(fn) };
}

test('the switch is the page tag', () => {
  const page = (content) => ({ querySelector: () => (content === null ? null : { getAttribute: () => content }) });
  assert.equal(sharedReaderPage(page('shared')), true);
  assert.equal(sharedReaderPage(page(null)), false);
});

test('unlock uses the present unlock page, and its answer is taken once, at its own address', () => {
  const book = '/read/bk_genesis/ed_v1-brenton?at=1%3A3';
  const here = site(book);
  const reader = websiteReader('ethiopiancanon', here);
  reader.unlock({ path: book, intent: 'listen' });
  const to = new URL(here.went[0], 'https://site.invalid');
  assert.equal(to.pathname, '/upgrade');
  assert.deepEqual(Object.fromEntries(to.searchParams), { source: 'content', return: book, intent: 'listen' });
  here.store.set('ethiopiancanon:resume-after-unlock', JSON.stringify({ path: '/read/other/book', intent: 'listen' }));
  assert.equal(reader.takeResume(), null);
  here.store.set('ethiopiancanon:resume-after-unlock', JSON.stringify({ path: book, intent: 'note:7' }));
  assert.equal(reader.takeResume(), 'note:7');
  assert.equal(reader.takeResume(), null);
});

test('a “listen” link starts the recording once, and only where the older reader did', () => {
  for (const [path, intent] of [
    ['/read-document/devotional/2026-12-07?date=2026-12-07&listen=1', 'listen'], ['/read-document/learning/2026-12-07?listen=1', 'listen'],
    ['/read/bk_dr1899-genesis/ed_dr1899-genesis?listen=1', 'listen'], ['/read/bk_genesis/ed_v1-brenton?listen=1', null],
    ['/read-document/lesson/a.1?listen=1', null], ['/read-document/devotional/2026-12-07?date=2026-12-07', null]]) {
    const reader = websiteReader('aquinas', site(path));
    assert.equal(reader.takeResume(), intent, path);
    assert.equal(reader.takeResume(), null);
  }
  // Unused at its own address (the reading did not load), it does not start another text.
  const elsewhere = site('/read-document/devotional/2026-12-07?listen=1'), later = websiteReader('aquinas', elsewhere);
  elsewhere.location.pathname = '/read/bk_summa-theologiae/ed_summa-theologiae-1920';
  assert.equal(later.takeResume(), null);
  // Another app's Bible has no such links.
  assert.equal(websiteReader('ethiopiancanon', site('/read/bk_dr1899-genesis/ed_dr1899-genesis?listen=1')).takeResume(), null);
});

test('an account change in another tab starts the page again, on every page but a sign-in link’s own', () => {
  for (const [path, reloads] of [['/read/bk_genesis/ed_v1-brenton', 1], ['/account', 1], ['/signin', 1], ['/auth/magic-link/x', 0]]) {
    const here = site(path);
    reloadOnAccountChange('ethiopiancanon', here);
    here.listeners[0]({ key: 'ethiopiancanon:session', oldValue: 'a', newValue: null });
    here.listeners[0]({ key: 'ethiopiancanon:cte:theme', oldValue: 'a', newValue: null });
    assert.equal(here.went.length, reloads);
  }
});

test('a page the browser kept for Back starts again when the account changed meanwhile', () => {
  const here = site('/read/bk_genesis/ed_v1-brenton');
  let token = 'a';
  here.localStorage = { getItem: () => token };
  const on = {};
  here.addEventListener = (type, fn) => { on[type] = fn; };
  reloadOnAccountChange('ethiopiancanon', here);
  on.pagehide();
  on.pageshow({ persisted: true });
  assert.equal(here.went.length, 0);
  token = null;
  on.pageshow({ persisted: true });
  assert.equal(here.went.length, 1);
});

test('signing in to save a book comes back to its page', () => {
  const book = '/read/bk_genesis/ed_v1-brenton?at=1%3A3';
  const here = site(book);
  websiteReader('ethiopiancanon', here).returnHere();
  assert.equal(here.store.get('ethiopiancanon:reader-return'), book);
  here.sessionStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  websiteReader('ethiopiancanon', here).returnHere();
});

test('a book opened from inside the site is one page view; its page turns are not', () => {
  let path = '/home';
  let tell;
  const seen = [];
  const site = { _paq: { push: (entry) => seen.push(entry) } };
  countOpenings({ current: () => path, subscribe: (fn) => { tell = fn; } }, site);
  const go = (to) => { path = to; tell(); };
  go('/read/bk_genesis/ed_v1-brenton');
  go('/read/bk_genesis/ed_v1-brenton?at=1%3A3');
  assert.deepEqual(seen, [['trackPageView']]);
  go('/library');
  go('/read-document/lesson/foundation.1');
  go('/read/bk_genesis/ed_v1-brenton');
  assert.equal(seen.length, 3);
  delete site._paq; // Do Not Track
  go('/read/bk_exodus/ed_v2-brenton');
  assert.equal(seen.length, 3);
});

test('an early answer is used once, only for the session it was asked with', async () => {
  const network = async () => 'network';
  const early = () => [{ url: 'https://api.invalid/a', token: 'one', answer: Promise.resolve('early') }];
  const one = earlyFetch(early(), network);
  const headers = { Authorization: 'Bearer one' };
  assert.equal(await one('https://api.invalid/a', { headers: { Authorization: 'Bearer two' } }), 'network');
  assert.equal(await one('https://api.invalid/a'), 'network');
  assert.equal(await one('https://api.invalid/a', { method: 'POST', headers }), 'network');
  assert.equal(await one('https://api.invalid/a', { headers }), 'early');
  assert.equal(await one('https://api.invalid/a', { headers }), 'network');
  const failed = earlyFetch([{ url: 'https://api.invalid/a', token: null, answer: Promise.reject(new Error('offline')) }], network);
  assert.equal(await failed('https://api.invalid/a'), 'network');
});
