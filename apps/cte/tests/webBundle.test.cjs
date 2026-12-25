const assert = require('node:assert/strict');
const test = require('node:test');

/** The browser's part of the stand-in: enough of a textarea to show what is asked of it. */
test('one entity is decoded by the browser, and an unknown one is left as written', () => {
  const known = { '&amp;': '&', '&eacute;': 'é', '&semi;': ';', '&copyfoo;': '©foo;', '&nonsense;': '&nonsense;' };
  globalThis.document = { createElement: () => ({ set innerHTML(v) { this.value = known[v]; } }) };
  const { decodeHTML, decodeHTMLStrict } = require('../src/web/entities.js');
  assert.equal(decodeHTML('&amp;'), '&');
  assert.equal(decodeHTMLStrict('&eacute;'), 'é');
  assert.equal(decodeHTMLStrict('&semi;'), ';');
  assert.equal(decodeHTMLStrict('&copyfoo;'), '&copyfoo;');
  assert.equal(decodeHTMLStrict('&nonsense;'), '&nonsense;');
  delete globalThis.document;
});

test('only the website leaves the tables out, and Aquinas keeps its calendar', () => {
  const load = (vertical) => {
    process.env.APP_VERTICAL = vertical;
    delete require.cache[require.resolve('../metro.config.js')];
    const { resolver } = require('../metro.config.js');
    const context = { resolveRequest: (_c, name) => ({ filePath: name }) };
    return (name, platform) => resolver.resolveRequest(context, name, platform).filePath.split('/').pop();
  };
  const eb = load('ethiopiancanon');
  assert.equal(eb('entities', 'web'), 'entities.js');
  assert.equal(eb('./calendar.generated', 'web'), 'noCalendar.js');
  for (const phone of ['android', 'ios']) {
    assert.equal(eb('entities', phone), 'entities');
    assert.equal(eb('./calendar.generated', phone), 'calendar.generated');
  }
  assert.equal(load('aquinas')('./calendar.generated', 'web'), 'calendar.generated');
});

test('only the released website runs each module when it is first used', async () => {
  delete require.cache[require.resolve('../metro.config.js')];
  const { transformer } = require('../metro.config.js');
  const inline = async (platform, dev) => (await transformer.getTransformOptions([], { platform, dev, hot: false }, async () => []))?.transform?.inlineRequires;
  const untouched = await inline('android', false);
  assert.equal(await inline('web', false), true);
  assert.notEqual(untouched, true);
  assert.deepEqual(await inline('ios', false), untouched);
  assert.deepEqual(await inline('web', true), untouched);
});
