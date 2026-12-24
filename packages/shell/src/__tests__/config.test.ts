import { authConfig, parseVerticalConfig, readerThemes, sells, VerticalConfigError } from '../config';

const EC = require('./fixtures/ec.vertical.json');
const AQ = require('./fixtures/aquinas.vertical.json');
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

describe('VerticalConfig (fail-fast)', () => {
  test('the EC and Aquinas fixtures parse with every switch as written', () => {
    const ec = parseVerticalConfig(EC);
    expect(ec.key).toBe('ethiopiancanon');
    expect(ec.shell.tabs).toEqual(['home', 'library', 'courses', 'account']);
    expect(ec.features).toEqual({ verseNumbers: true, treeToc: true, annotations: true, editions: true, readAlong: true, downloads: true, courses: true, daily: false, progressSync: true });
    const aq = parseVerticalConfig(AQ);
    expect(aq.shell.home).toEqual(['daily', 'library']);
    expect(aq.auth.google).toEqual({ webClientId: null, iosClientId: null });
  });

  test('progressSync is stated like every other switch (no silent default; STANDARDS.md)', () => {
    const bad = clone(EC);
    delete bad.features.progressSync;
    expect(() => parseVerticalConfig(bad)).toThrow(/features\.progressSync: true or false/);
  });

  test('every problem is listed at once, and nothing is defaulted for a required key', () => {
    const bad = clone(EC);
    bad.key = 'Ethiopian Canon';
    delete bad.theme.light.accent;
    bad.features.verseNumber = true;
    delete bad.features.readAlong;
    bad.shell.tabs = ['home', 'home', 'shop'];
    bad.content.apiBase = 'not a url';
    delete bad.legal;
    let err: VerticalConfigError | null = null;
    try { parseVerticalConfig(bad); } catch (e) { err = e as VerticalConfigError; }
    expect(err).toBeInstanceOf(VerticalConfigError);
    expect(err!.problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/^key:/),
      'theme.light.accent: required',
      expect.stringMatching(/^features\.readAlong:/),
      expect.stringMatching(/^features\.verseNumber: not a shell feature/),
      'shell.tabs: "home" is listed twice',
      expect.stringMatching(/^shell\.tabs: "shop" is not one of/),
      'content.apiBase: an http(s) URL',
      'legal: required',
    ]));
  });

  test('a tab or section for a feature that is off is refused (it would be an empty screen)', () => {
    const bad = clone(AQ);
    bad.features.daily = false;
    expect(() => parseVerticalConfig(bad)).toThrow(/shell: "daily" is shown but features.daily is false/);
  });

  test('a vertical with no way to sign in is refused', () => {
    const bad = clone(AQ);
    Object.assign(bad.auth, { password: false, magicLink: false, google: null, apple: null });
    expect(() => parseVerticalConfig(bad)).toThrow(/no way to sign in/);
  });

  test('theme tokens become the three reader themes; sepia is the light theme when the vertical has none', () => {
    const t = readerThemes(parseVerticalConfig(EC));
    expect(t.light.colors.background).toBe('#fbf7ef');
    expect(t.dark.colors.accent).toBe('#d8a74a');
    expect(t.sepia.colors).toEqual(t.light.colors);
    const own = readerThemes(parseVerticalConfig({ ...EC, theme: { ...EC.theme, sepia: { ...EC.theme.light, background: '#f4ecd8' } } }));
    expect(own.sepia.colors.background).toBe('#f4ecd8');
    expect(t.light.fonts).toEqual({ serif: 'Georgia', sans: 'System' });
  });

  test('auth config: a null Google id is no Google provider (never a broken button); X-App is the key', () => {
    const a = authConfig(parseVerticalConfig(AQ));
    expect(a.app).toBe('aquinas');
    expect(a.providers).toEqual({ password: true, magicLink: true, google: null, apple: null });
    expect(a.brand.name).toBe('Learn Thomas Aquinas');
  });

  test('a vertical with no store product ids sells nothing', () => {
    expect(sells(parseVerticalConfig(AQ))).toBe(false);
    expect(sells(parseVerticalConfig(EC))).toBe(true);
  });
});

test.each([[null], ['google'], [['apple', 'apple']], [['google', 'unknown']]])('rejects invalid native provider defaults %j', nativeProviders => {
  expect(() => parseVerticalConfig({ ...EC, auth: { ...EC.auth, nativeProviders } })).toThrow(/auth.nativeProviders/);
});
