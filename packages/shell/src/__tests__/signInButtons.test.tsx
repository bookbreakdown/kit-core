/**
 * Google, Apple and email, on every platform and wherever a person can sign in (owner, Dec 24). Fails when either app
 * loses one of the three on the website, iPhone or Android, or when one is narrower than the others.
 */
import { act, fireEventAsync, renderAsync } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { useProviderConfig } from '../../../../apps/cte/src/providerConfig';
import { verticalFromFiles } from '../config';
import { localZone } from '../content';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.mock('../../../auth/src/ui/GoogleButton', () => jest.requireActual('../../../auth/src/ui/GoogleButton.web'));
jest.mock('../../../auth/src/ui/AppleButton', () => jest.requireActual('../../../auth/src/ui/AppleButton.web'));
jest.mock('expo-web-browser', () => ({}));

const api = '/api/v1/content';
const original = { os: Platform.OS, select: Platform.select, fetch: global.fetch, window: global.window };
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

async function open(key: string, platform: ShellHost['platform'], route: 'account' | 'reader', answer = true) {
  Object.assign(Platform, { OS: platform, select: (spec: Record<string, unknown>) =>
    platform in spec ? spec[platform] : platform !== 'web' && 'native' in spec ? spec.native : spec.default });
  global.window = { isSecureContext: true, location: { protocol: 'https:' }, sessionStorage: { getItem: () => null },
    google: { accounts: { id: {} } }, AppleID: { auth: {} }, addEventListener() {}, removeEventListener() {} } as never;
  const fixture = scenario(key, platform);
  global.fetch = answer ? fixture.fetch : jest.fn().mockRejectedValue(new Error('offline'));
  const host: ShellHost = {
    platform, appVersion: '1', kv: memoryKv(), history: memoryHistory(route === 'account' ? '/account' : fixture.reader), fetch: fixture.fetch,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
    nativeStore: platform === 'web' ? undefined : { identify: async () => {}, product: async () => null, purchase: async () => 'cancelled', restore: async () => {} },
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, 'buttons-' + ++sequence),
  };
  function Host() {
    const { vertical, adapter } = useProviderConfig(fixture.base, false);
    return vertical && <ShellApp config={vertical} host={{ ...host, authUi: { providerHandoff: adapter } }} />;
  }
  return renderAsync(<Host />);
}

afterEach(() => {
  Object.assign(Platform, { OS: original.os, select: original.select });
  global.fetch = original.fetch;
  global.window = original.window;
  jest.restoreAllMocks();
});

/** All three are direct rows of one column, so they fill it, and none of them sets its own width or side. */
function expectThreeEqual(view: Awaited<ReturnType<typeof renderAsync>>) {
  const start = find(view.toJSON(), 'auth-step-start');
  const rows = (start?.children ?? []).filter((child: any) => ['auth-google', 'auth-apple', 'auth-continue-email'].includes(idOf(child)));
  expect(rows.map(idOf)).toEqual(['auth-google', 'auth-apple', 'auth-continue-email']);
  for (const row of rows) {
    const style = StyleSheet.flatten(row.props.style) ?? {};
    expect([idOf(row), style.width ?? '100%', style.maxWidth, style.alignSelf]).toEqual([idOf(row), '100%', undefined, undefined]);
  }
}

/** Google's website button is a plain <div data-testid>. */
const idOf = (node: any) => node?.props?.testID ?? node?.props?.['data-testid'];
function find(node: any, id: string): any {
  if (Array.isArray(node)) return node.map(n => find(n, id)).find(Boolean);
  return idOf(node) === id ? node : node?.children ? find(node.children, id) : undefined;
}

describe.each(['ethiopiancanon', 'aquinas'])('%s', key => {
  test.each(['web', 'ios', 'android'] as const)('%s: the account window', async platform => {
    const view = await open(key, platform, 'account');
    expectThreeEqual(view);
    if (platform === 'web') {
      // Google draws its own button and never wider than 400: the window must stay inside that.
      const panel = StyleSheet.flatten(view.getByTestId('shell-signin-modal').props.style);
      expect(panel.maxWidth).toBeLessThanOrEqual(400);
    }
  });

  test.each(['ios', 'android'] as const)('%s: the account window when the launch request fails', async platform => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expectThreeEqual(await open(key, platform, 'account', false));
  });

  // The website has no store in its reader: Buy there opens the same account window.
  test.each(['ios', 'android'] as const)('%s: after pressing Buy', async platform => {
    const view = await open(key, platform, 'reader');
    await view.findByTestId('fake-host');
    act(() => hostApi.onMessage!({ type: 'ready' }));
    act(() => hostApi.onMessage!({ type: 'tap', zone: 'center' }));
    await fireEventAsync.press(await view.findByTestId('reader-action-unlock'));
    await fireEventAsync.press(await view.findByTestId('shell-store-buy'));
    expectThreeEqual(view);
  });

  test('the website reader sells nothing itself', async () => {
    const view = await open(key, 'web', 'reader');
    await view.findByTestId('fake-host');
    act(() => hostApi.onMessage!({ type: 'ready' }));
    act(() => hostApi.onMessage!({ type: 'tap', zone: 'center' }));
    await fireEventAsync.press(await view.findByTestId('reader-action-unlock'));
    await view.findByTestId('shell-offer-dismiss');
    expect(view.queryByTestId('shell-store-buy')).toBeNull();
  });
});
