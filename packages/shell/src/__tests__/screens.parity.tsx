import { act, fireEventAsync, renderAsync } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { useProviderConfig } from '../../../../apps/cte/src/providerConfig';
import { verticalFromFiles } from '../config';
import { localZone } from '../content';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

// Jest Expo resolves native files. Select the real web SDK wrappers on the web journey.
// Native uses the browser handoff buttons directly, without either SDK wrapper.
jest.mock('../../../auth/src/ui/GoogleButton', () => jest.requireActual('../../../auth/src/ui/GoogleButton.web'));
jest.mock('../../../auth/src/ui/AppleButton', () => jest.requireActual('../../../auth/src/ui/AppleButton.web'));
jest.mock('expo-web-browser', () => ({}));
jest.mock('../aquinas/useLocalDay', () => ({ useLocalDay: () => require('./fixtures/aq-daily.json').item.date }));

const platforms = ['web', 'ios', 'android'] as const;
const allowed: Record<string, string> = require('./phone-differences.json');
const api = '/api/v1/content';
type Features = Record<string, Set<string>>;
let sequence = 0;

function scenario(key: string, platform: ShellHost['platform']) {
  const dir = '../../../../apps/cte/verticals/' + key;
  const base = verticalFromFiles(require(dir + '/vertical.json'), require(dir + '/theme.json'));
  const aq = key === 'aquinas';
  const work = aq ? 'bk_summa-theologiae' : 'bk_genesis';
  const edition = aq ? 'ed_summa-theologiae-1920' : 'ed_v1-brenton';
  const unit = aq ? '?unit=I.2.3' : '';
  const path = api + '/works/' + work + '/editions/' + edition + '/';
  const daily = require('./fixtures/aq-daily.json');
  const date = daily.item.date;
  const offerKey = aq ? 'catalogue:aquinas' : 'ec-unlock';
  const offer = { key: offerKey, product_key: 'catalogue:' + key, title: 'Unlock', body: 'One purchase',
    cta: 'Unlock', dismiss: 'Not now', store_product_ids: { play: 'fixture', app_store: 'fixture' } };
  const answers = {
    ...(aq ? AQ_ANSWERS : EC_ANSWERS),
    '/api/app/config': { data: {
      google: { web_client_id: 'fixture' }, apple: { service_id: 'fixture' },
      revenuecat: { public_sdk_key: platform === 'ios' ? 'appl_fixture' : 'goog_fixture' },
      native_provider_sign_in: ['google', 'apple'],
    } },
    '/api/user': { data: { id: 9, name: 'Fixture', email: 'reader@example.test', billing_customer_id: 'fixture' } },
    [api + '/offer']: { owned: false, offer },
    [api + '/daily/archive?through=' + date + '&timezone=' + localZone()]: { dates: [] },
    [api + '/courses/foundation']: { course: { ...require('./fixtures/ec-courses.json').courses[0],
      lessons: [{ id: 'foundation.1', n: 1, title: 'Introduction', document: { kind: 'lesson', id: 'foundation.1' },
        access: { state: 'free' } }] }, offers: [] },
    [api + '/works/bk_dr1899-gen']: { ...require('./fixtures/ec-work-genesis.json'),
      work: { ...require('./fixtures/ec-work-genesis.json').work, id: 'bk_dr1899-gen' } },
    [api + '/courses']: require('./fixtures/' + (aq ? 'aq' : 'ec') + '-courses.json'),
    [api + '/daily?date=' + date + '&timezone=' + localZone()]: { ...daily, item: { ...daily.item, date } },
    [api + '/toc']: require('./fixtures/' + (aq ? 'aq' : 'ec') + '-toc.json'),
    [api + '/toc?node=I.2']: require('./fixtures/aq-toc-node-I.2.json'),
    [path + 'document' + unit]: {
      document: { title: aq ? 'Summa' : 'Genesis', revisionId: 'fixture', finishChapterIndex: null,
        chapters: [{ index: 0, title: 'Chapter 1', wordCount: 1, markdown: 'Text', blocks: [{ markdown: 'Text', path: '1' }] }] },
      access: { state: 'preview', offerKey }, offers: { [offerKey]: offer },
    },
    [path + 'audio' + unit]: { offers: [], playlist: { id: edition, title: 'Audio', finishTrackIndex: null,
      tracks: [{ id: edition + ':1', index: 0, title: 'Chapter 1', durationSeconds: 100, backMatter: false,
        source: { kind: 'url', url: 'https://fixture.invalid/audio' }, access: { state: 'free' } }] } },
    [path + 'annotations' + unit]: { annotations: [], offers: [] },
  };
  return { base, fetch: fixtureFetch(answers), reader: '/read/' + work + '/' + edition + unit };
}

// Walk host output only. Include structural IDs and actions without IDs, including accessible links.
function features(tree: any): Set<string> {
  const found = new Set<string>();
  function visit(node: any) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    const p = node.props;
    if (p.accessibilityElementsHidden || p.importantForAccessibility === 'no-hide-descendants' || p.visible === false) return;
    const id = p.testID ?? p['data-testid'];
    const role = p.accessibilityRole ?? p.role;
    if (id) found.add(id);
    else if (role === 'main') found.add('main');
    else if (role || p.onPress || p.onValueChange) {
      const label = p.accessibilityLabel ?? words(node);
      if (label) found.add((role ?? 'control') + ' ' + label.replace(/\s+/g, ' ').trim());
    }
    visit(node.children);
  }
  function words(node: any): string {
    return typeof node === 'string' ? node : (node.children ?? []).map(words).join('').trim();
  }
  visit(tree);
  return found;
}

async function journey(key: string, platform: ShellHost['platform']) {
  Object.assign(Platform, { OS: platform, select: (spec: Record<string, unknown>) =>
    platform in spec ? spec[platform] : platform !== 'web' && 'native' in spec ? spec.native : spec.default });
  const fixture = scenario(key, platform);
  global.fetch = fixture.fetch;
  const result: Features = {};
  async function open(route: string, signedIn = false) {
    const engine = new FakeEngine();
    const host: ShellHost = {
      platform, appVersion: '1', kv: memoryKv(), history: memoryHistory(route), fetch: fixture.fetch,
      session: { get: async () => signedIn ? 'fixture' : null, set: async () => {}, clear: async () => {} },
      engineFactory: () => engine, hostComponent: FakeHost,
      nativeStore: platform === 'web' ? undefined : { identify: async () => {}, product: async () => null,
        purchase: async () => 'cancelled', restore: async () => {} },
      downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, 'parity-' + ++sequence),
    };
    function Host() {
      const { vertical, adapter } = useProviderConfig(fixture.base, false);
      return vertical && <ShellApp config={vertical} host={{ ...host, authUi: { providerHandoff: adapter } }} />;
    }
    const view = await renderAsync(<Host />);
    await view.findByTestId('shell-' + key);
    const capture = () => features(view.toJSON());
    return { view, capture, engine };
  }
  for (const signedIn of [false, true]) {
    const { view, capture } = await open('/account', signedIn);
    await view.findByTestId(signedIn ? 'account-home' : 'shell-signin-modal');
    const actions = capture();
    if (!signedIn) expect([...actions]).toEqual(expect.arrayContaining(['auth-google', 'auth-apple', 'auth-continue-email']));
    if (signedIn && platform !== 'web') expect([...actions]).toEqual(expect.arrayContaining(['account-link-google', 'account-link-apple']));
    result[signedIn ? 'account' : 'login'] = actions;
    await view.unmountAsync();
  }
  const home = await open('/');
  result.home = home.capture();
  expect([...result.home].some(id => /Try again/.test(id))).toBe(false);
  const menu = home.view.queryByTestId('native-navigation-open');
  result.menu = new Set();
  if (menu) {
    await fireEventAsync.press(menu);
    result.menu = home.capture();
  }
  await home.view.unmountAsync();
  const { view, capture } = await open(fixture.reader);
  await view.findByTestId('fake-host');
  act(() => hostApi.onMessage!({ type: 'ready' }));
  const tap = () => act(() => hostApi.onMessage!({ type: 'tap', zone: 'center' }));
  const press = async (id: string) => fireEventAsync.press(await view.findByTestId(id));
  result.reader = capture();
  tap();
  const chrome = capture();
  chrome.forEach(id => result.reader.add(id));
  await press('reader-settings-button');
  await view.findByTestId('reader-settings');
  result.settings = new Set([...capture()].filter(id => !chrome.has(id)));
  await view.unmountAsync();
  const listen = await open(fixture.reader);
  await listen.view.findByTestId('fake-host');
  act(() => hostApi.onMessage!({ type: 'ready' }));
  tap();
  await fireEventAsync.press(await listen.view.findByTestId('reader-action-listen'));
  await listen.view.findByTestId('mini-toggle');
  expect(listen.engine.st.playing).toBe(true);
  result.listen = listen.capture();
  await listen.view.unmountAsync();
  const unlock = await open(fixture.reader);
  await unlock.view.findByTestId('fake-host');
  act(() => hostApi.onMessage!({ type: 'ready' }));
  tap();
  const before = unlock.capture();
  await fireEventAsync.press(await unlock.view.findByTestId('reader-action-unlock'));
  await unlock.view.findByTestId('shell-offer-dismiss');
  result.offer = new Set([...unlock.capture()].filter(id => !before.has(id)));
  await unlock.view.unmountAsync();
  return result;
}

test('compare rendered platform features', async () => {
  const original = { os: Platform.OS, select: Platform.select, fetch: global.fetch, window: global.window };
  global.window = { isSecureContext: true, location: { protocol: 'https:' }, sessionStorage: { getItem: () => null },
    google: { accounts: { id: {} } }, AppleID: { auth: {} }, addEventListener() {}, removeEventListener() {} } as any;
  const differences: string[] = [];
  const seen = new Set<string>();
  try {
    for (const key of ['ethiopiancanon', 'aquinas']) {
      const renders: Features[] = [];
      for (const platform of platforms) renders.push(await journey(key, platform));
      for (const surface of Object.keys(renders[0])) {
        const union = new Set(renders.flatMap(render => [...render[surface]]));
        for (const id of [...union].sort()) {
          const present = platforms.filter((_, i) => renders[i][surface].has(id));
          if (present.length === platforms.length) continue;
          const row = [key, surface, present.join('+'), id].join(' | ');
          const reason = allowed[row]?.trim();
          if (reason) seen.add(row);
          else differences.push(row);
          process.stdout.write((reason ? 'PHONE ' : 'FAIL ') + row + (reason ? ' | ' + reason : '') + '\n');
        }
        process.stdout.write([key, surface, ...renders.map(render => render[surface].size)].join(' ') + '\n');
      }
    }
  } finally {
    Object.assign(Platform, { OS: original.os, select: original.select });
    global.fetch = original.fetch;
    global.window = original.window;
  }
  expect(Object.keys(allowed).filter(row => !seen.has(row))).toEqual([]);
  if (differences.length) throw Error(differences.length + ' unapproved differences in rendered features');
});
