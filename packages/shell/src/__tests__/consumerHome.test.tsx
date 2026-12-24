import { act, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { localZone } from '../content';
import { localDay } from '../aquinas/timeZone';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

const USER = { id: 7, name: 'Jo', email: 'jo@example.com', billing_customer_id: 'b7' };
async function home(name: 'aquinas' | 'ethiopiancanon', purchase?: { state: string }) {
  const dir = '../../../../apps/cte/verticals/' + name;
  const config = parseVerticalConfig({ ...require(dir + '/vertical.json'), theme: require(dir + '/theme.json') });
  const history = memoryHistory('/');
  const date = localDay(new Date());
  const daily = require('./fixtures/aq-daily.json');
  const host: ShellHost = {
    platform: 'web', appVersion: '1.0', kv: memoryKv(), history,
    engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
    session: { get: async () => purchase ? 'tok' : null, set: async () => {}, clear: async () => {} },
    fetch: withBuyer(purchase, name === 'ethiopiancanon' ? EC_ANSWERS : {
      ['/api/v1/content/daily?date=' + date + '&timezone=' + localZone()]: { ...daily, item: { ...daily.item, date } },
      '/api/v1/content/courses': require('./fixtures/aq-courses.json'),
    }),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, page: within(await view.findByTestId('consumer-home')) };
}

/** The page's answers, plus (for a signed-in reader) the account and what the shop says about its purchase. */
function withBuyer(purchase: { state: string } | undefined, answers: Record<string, unknown>): typeof fetch {
  if (!purchase) return fixtureFetch(answers);
  return (input, init) => fixtureFetch({ ...answers, '/api/user': USER,
    '/api/v1/content/offer/checkout/status': { state: purchase.state } })(input, init);
}

test.each(['learning', 'devotional'])('Aquinas orders the six sections and opens the %s tab', async kind => {
  const { view, history, page } = await home('aquinas');
  expect(page.getAllByTestId(/^home-section-/).map(node => node.props.testID.slice(13)))
    .toEqual(['strip', 'hero', 'courses', 'bible', 'upgrade', 'shelf']);
  expect(await page.findByText('The gift has a giver')).toBeTruthy();
  await fireEventAsync.press(page.getByTestId('today-' + kind));
  expect(history.current()).toBe('/daily?part=' + kind);
  expect(view.getByTestId('today-tab-' + kind).props.accessibilityState.selected).toBe(true);
  await view.unmountAsync();
});

test('Ethiopian Bible keeps its hero, map, featured course, shelf and upgrade', async () => {
  const { view, page } = await home('ethiopiancanon');
  expect(page.getAllByTestId(/^consumer-(hero|home-map|home-featured-course|home-upgrade)$/).map(node => node.props.testID))
    .toEqual(['consumer-hero', 'consumer-home-map', 'consumer-home-featured-course', 'consumer-home-upgrade']);
  expect(page.queryByTestId('consumer-home-today')).toBeNull();
  expect(page.queryByTestId('consumer-home-bible')).toBeNull();
  expect(view.queryByTestId('consumer-nav-daily')).toBeNull();
  await view.unmountAsync();
});

// #732: a buyer who comes back from the shop must not be asked to buy again.
/** The browser's page and window events (the test environment has neither). */
const page = new EventTarget(); const tab = new EventTarget();
const g = globalThis as Record<string, unknown>;
const kept = { document: g.document, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener };
beforeAll(() => {
  g.document = Object.assign(page, { visibilityState: 'visible' });
  g.addEventListener = tab.addEventListener.bind(tab); g.removeEventListener = tab.removeEventListener.bind(tab);
});
afterAll(() => { Object.assign(g, kept); });
test('a signed-in reader stops seeing the unlock offers once the shop says the purchase is unlocked', async () => {
  const purchase = { state: 'none' };
  const { view } = await home('ethiopiancanon', purchase);
  await waitFor(() => expect(view.queryByTestId('consumer-home-upgrade')).toBeTruthy());
  expect(view.queryByTestId('consumer-nav-upgrade')).toBeTruthy();
  purchase.state = 'unlocked';
  await act(async () => { tab.dispatchEvent(new Event('focus')); });
  await waitFor(() => expect(view.queryByTestId('consumer-home-upgrade')).toBeNull());
  expect(view.queryByTestId('consumer-nav-upgrade')).toBeNull();
  await view.unmountAsync();
});

test.each(['ethiopiancanon', 'aquinas'] as const)('a reader whose purchase is already unlocked is never shown the unlock offers (%s)', async (name) => {
  const { view } = await home(name, { state: 'unlocked' });
  expect(view.queryByTestId('consumer-home-upgrade')).toBeNull();
  expect(view.queryByTestId('consumer-nav-upgrade')).toBeNull();
  await view.unmountAsync();
});

test('a reader who has not bought keeps the way to buy when the shop cannot answer', async () => {
  const { view } = await home('ethiopiancanon', { state: 'no answer' });
  await waitFor(() => expect(view.queryByTestId('consumer-nav-upgrade')).toBeTruthy());
  expect(view.queryByTestId('consumer-home-upgrade')).toBeTruthy();
  await view.unmountAsync();
});
