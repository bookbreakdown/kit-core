import { ScrollView } from 'react-native';
import { act, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey, findNode, parseContentTree } from '@libraryofages/kit-core';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { extendedPlaceKey, lastPlaceKey, placeOf } from '../navigator/placeMemory';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

/**
 * Chunk 10 (spec continuous-bible-navigation, behaviours 9 and 12, acceptance 18–20 and 25's Home rows): the navigator
 * Home for both apps, rendered from fixtures trimmed from the stage API (`/toc`, `/daily`, `/courses`), and the gate that
 * keeps today's Home and today's menu exactly while the API has no tree.
 */
const vertical = (key: string) => {
  const dir = `../../../../apps/cte/verticals/${key}`;
  return parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
};
const EC_NAV = vertical('ethiopiancanon');
const AQ_NAV = vertical('aquinas');
/** The Ethiopian Bible config of the tested build (Mobile Kit 4daa8a2): no navigator block, `features.daily` false. */
const EC_4DAA8A2 = parseVerticalConfig({
  ...require('./fixtures/ec.vertical.4daa8a2.json'),
  theme: require('../../../../apps/cte/verticals/ethiopiancanon/theme.json'),
});

const TODAY = dailyDateKey(new Date());
const dated = (answer: { item: Record<string, unknown> }) => ({ ...answer, item: { ...answer.item, date: TODAY } });
const EC_TOC = require('./fixtures/ec-toc-home.json');
const W = '/api/v1/content/works';
const EC_HOME = {
  ...EC_ANSWERS,
  '/api/v1/content/toc': EC_TOC,
  [`/api/v1/content/daily?date=${TODAY}`]: dated(require('./fixtures/ec-daily.json')),
  '/api/v1/content/courses': require('./fixtures/ec-courses.json'),
  // Genesis · Summary is free: its recording (the captured Genesis recording list serves as its answer).
  [`${W}/bk_genesis/editions/ed_v1-summary/audio`]: require('./fixtures/ec-genesis-brenton-audio-ch1-2.json'),
};
const AQ_HOME = {
  ...AQ_ANSWERS,
  '/api/v1/content/toc': require('./fixtures/aq-toc-home.json'),
  [`/api/v1/content/daily?date=${TODAY}`]: dated(require('./fixtures/aq-daily.json')),
  '/api/v1/content/courses': require('./fixtures/aq-courses.json'),
};
const ecTree = parseContentTree(EC_TOC);
let seq = 0;

async function boot(config: VerticalConfig, answers: Record<string, unknown>, entry = '/', kv = memoryKv()) {
  const history = memoryHistory(entry);
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const engine = new FakeEngine();
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    history, engineFactory: () => engine, hostComponent: FakeHost, fetch: fixtureFetch(answers, calls),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `home-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, calls, kv, engine };
}

const sectionOrder = (view: Awaited<ReturnType<typeof boot>>['view']) =>
  view.getAllByTestId(/^home-section-/).map((n) => String(n.props.testID).replace('home-section-', ''));

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; });

describe('Ethiopian Bible Home (behaviour 9, M12)', () => {
  test('two hero buttons, "Start reading" without a place; no Genesis card; rows in the configured order', async () => {
    const { view, history } = await boot(EC_NAV, EC_HOME);
    const home = await view.findByTestId('navigator-home');
    await within(home).findByTestId('home-section-courses');
    expect(within(home).getByTestId('home-hero-primary')).toHaveTextContent(/^Start reading/);
    expect(within(home).getByTestId('home-hero-explore')).toHaveTextContent('Explore the 81 books');
    // No separate Genesis card, no second Genesis call to action.
    expect(view.queryByTestId('native-home')).toBeNull();
    expect(view.queryByTestId('native-home-feature-read')).toBeNull();
    expect(view.queryAllByText(/Read Genesis/)).toHaveLength(0);
    // Continue is absent without a place; the rest follow homeSections.
    expect(sectionOrder(view)).toEqual(['today', 'onlyIn', 'featuredExtended', 'listen', 'courses', 'browse']);
    // Today's reading: the API's tree item, with Listen.
    const todayRow = within(home).getByTestId('home-today');
    expect(todayRow).toHaveTextContent(/Abtilis · Canon 27 – Abtilis · Canon 31/);
    expect(within(todayRow).getByTestId('home-today-listen')).toBeTruthy();
    // Only in the Ethiopian Bible: the books the tree flags.
    expect(within(home).getByText('Only in the Ethiopian Bible')).toBeTruthy();
    expect(within(home).getByTestId('home-onlyin-canon-book-13')).toHaveTextContent('Kufale (Jubilees)');
    expect(within(home).queryByTestId('home-onlyin-canon-book-1')).toBeNull();
    // Beyond the 66, with the owner's copy.
    expect(within(home).getByTestId('home-section-featuredExtended'))
      .toHaveTextContent(/The books most Bibles leave out: Enoch, Jubilees, the Meqabyan books and more\./);
    expect(within(home).getByTestId('home-extended-listen')).toHaveTextContent(/Start listening$/);
    // Courses from /courses, each with Listen.
    expect(within(home).getByTestId('home-course-foundation')).toHaveTextContent(/Foundation/);
    expect(within(home).getByTestId('home-course-foundation-listen')).toBeTruthy();
    await fireEventAsync.press(within(home).getByTestId('home-hero-primary'));
    expect(history.current()).toBe('/read/bk_genesis/ed_v1-summary');
    await view.unmountAsync();
  });

  test('with a saved place the hero says "Continue Genesis 6" and opens it; Continue row shows it with Listen', async () => {
    const kv = memoryKv();
    kv.map.set(lastPlaceKey('ethiopiancanon'), JSON.stringify(placeOf(findNode(ecTree, 'ed_v1-brenton#6')!)));
    const { view, history } = await boot(EC_NAV, EC_HOME, '/', kv);
    const home = await view.findByTestId('navigator-home');
    await waitFor(() => expect(within(home).getByTestId('home-hero-primary')).toHaveTextContent(/^Continue Genesis 6/));
    expect(sectionOrder(view)[0]).toBe('continue');
    const row = within(home).getByTestId('home-continue');
    expect(row).toHaveTextContent(/Genesis 6/);
    expect(within(row).getByTestId('home-continue-listen')).toBeTruthy();
    await fireEventAsync.press(within(home).getByTestId('home-hero-primary'));
    expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton?at=6');
    await view.unmountAsync();
  });

  test('Browse counts come from the tree (46 / 27 / 8 and 27 extended); a tile opens the navigator', async () => {
    const { view } = await boot(EC_NAV, EC_HOME);
    const browse = await view.findByTestId('home-section-browse');
    expect(within(browse).getByTestId('home-browse-band-old-testament')).toHaveTextContent(/Old Testament46 books · 55 volumes/);
    expect(within(browse).getByTestId('home-browse-band-new-testament')).toHaveTextContent(/New Testament27 books$/);
    expect(within(browse).getByTestId('home-browse-band-books-of-church-order')).toHaveTextContent(/Books of Church Order8 books$/);
    expect(within(browse).getByTestId('home-browse-extended')).toHaveTextContent(/Beyond the 6627 texts/);
    await fireEventAsync.press(within(browse).getByTestId('home-browse-band-new-testament'));
    expect(await view.findByTestId('navigator-menu')).toBeTruthy();
    await view.unmountAsync();
  });

  test.each([false, true])('Church Order jumps to its measured section with extended=%s', async extended => {
    const kv = memoryKv();
    if (extended) kv.map.set('ethiopiancanon:listening:extended-only', '1');
    const { view } = await boot(EC_NAV, EC_HOME, '/', kv);
    await fireEventAsync.press(await view.findByTestId('home-browse-band-books-of-church-order'));
    const section = await view.findByTestId('navigator-section-volumes-83-90');
    expect(within(section).getAllByTestId(/^navigator-row-canon-book-/)).toHaveLength(8);
    const scroll = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    try {
      await fireEventAsync(section, 'layout', { nativeEvent: { layout: { y: 3180 } } });
      expect(scroll).toHaveBeenCalledWith({ y: 3180, animated: false });
    } finally { scroll.mockRestore(); await view.unmountAsync(); }
  });

  test('Beyond the 66 filters the drawer and a hidden New Testament can be restored explicitly', async () => {
    const { view } = await boot(EC_NAV, EC_HOME);
    await fireEventAsync.press(await view.findByTestId('home-browse-extended'));
    expect(view.queryByTestId('navigator-row-canon-book-1')).toBeNull();
    expect(view.queryByTestId('navigator-section-volumes-56-82')).toBeNull();
    expect(view.getByTestId('navigator-row-canon-book-74')).toBeTruthy();
    await fireEventAsync.press(view.getByTestId('navigator-close'));
    await fireEventAsync.press(view.getByTestId('home-browse-band-new-testament'));
    await fireEventAsync.press(view.getByText('Show New Testament'));
    expect(view.getByTestId('navigator-row-canon-book-47')).toBeTruthy();
    await view.unmountAsync();
  });

  test('"Beyond the 66" turns the extended switch on and starts at the first extended item in sequence', async () => {
    const { view, history, kv } = await boot(EC_NAV, EC_HOME);
    const button = await view.findByTestId('home-extended-listen');
    await fireEventAsync.press(button);
    await waitFor(() => expect(kv.map.get('ethiopiancanon:listening:extended-only')).toBe('1'));
    // The first narrated extended item: Kufale's summary (the Prayer of Manasseh, before it, has no narration).
    // It is locked for a guest: the reader opens there and the purchase offer shows.
    await waitFor(() => expect(history.current()).toBe('/read/bk_kufale-jubilees/ed_v15-summary'));
    expect(await view.findByTestId('shell-offer-ec-unlock')).toBeTruthy();
    await view.unmountAsync();
  });

  test('"Beyond the 66" resumes the saved extended place', async () => {
    const kv = memoryKv();
    kv.map.set(extendedPlaceKey('ethiopiancanon'), JSON.stringify(placeOf(findNode(ecTree, 'ed_v15-charles-1902#1')!)));
    const { view, history } = await boot(EC_NAV, EC_HOME, '/', kv);
    const button = await view.findByTestId('home-extended-listen');
    await waitFor(() => expect(button).toHaveTextContent(/Resume listening$/));
    await fireEventAsync.press(button);
    await waitFor(() => expect(kv.map.get('ethiopiancanon:listening:extended-only')).toBe('1'));
    await waitFor(() => expect(history.current()).toBe('/read/bk_kufale-jubilees/ed_v15-charles-1902?at=1'));
    await view.unmountAsync();
  });

  test('Listen on a free row opens the item and plays it through the player', async () => {
    const { view, history, engine } = await boot(EC_NAV, EC_HOME);
    const listen = await view.findByTestId('home-listen-start-listen');
    await fireEventAsync.press(listen);
    await waitFor(() => expect(engine.loads.length).toBeGreaterThan(0));
    await waitFor(() => expect(engine.st.playing).toBe(true));
    expect(history.current()).toBe('/read/bk_genesis/ed_v1-summary');
    await view.unmountAsync();
  });
});

describe('Aquinas Home (behaviour 12, M16)', () => {
  test('leads with Today\'s Devotional (dated, the occasion, Listen and Read), then Today\'s Learning, courses, the Summa Parts, archives', async () => {
    const { view, history } = await boot(AQ_NAV, AQ_HOME);
    const home = await view.findByTestId('navigator-home');
    const devotional = await within(home).findByTestId('home-devotional');
    // The devotional is the hero, above every section.
    expect(within(view.getByTestId('home-hero')).getByTestId('home-devotional')).toBeTruthy();
    expect(devotional).toHaveTextContent(/Today’s devotional · Advent/);
    expect(devotional).toHaveTextContent(/The gift has a giver/);
    expect(devotional).toHaveTextContent(/Sunday 13 December 2026 · from ST III, q\. 2, a\. 8, respondeo · 5 min/);
    expect(within(devotional).getByTestId('home-devotional-listen')).toBeTruthy();
    await within(home).findByTestId('home-section-courses');
    expect(sectionOrder(view)).toEqual(['dailyLearning', 'courses', 'summaParts', 'archives']);
    const learning = within(home).getByTestId('home-learning');
    expect(learning).toHaveTextContent(/What makes a proof a proof\?/);
    expect(within(learning).getByTestId('home-learning-listen')).toBeTruthy();
    // The Summa: the Parts as tiles, counts from the tree; no switches anywhere on Home.
    expect(within(home).getAllByTestId(/^home-part-/)).toHaveLength(7);
    expect(within(home).getByTestId('home-part-I')).toHaveTextContent(/119 q\./);
    expect(within(home).getByTestId('home-section-summaParts')).toHaveTextContent(/3,125 articles/);
    expect(within(home).queryByTestId('home-section-featuredExtended')).toBeNull();
    await fireEventAsync.press(within(devotional).getByTestId('home-devotional-read'));
    expect(history.current()).toBe('/read-document/devotional/advent-15');
    await view.unmountAsync();
  });

  test('a Summa Part tile opens the navigator at that Part', async () => {
    const { view } = await boot(AQ_NAV, { ...AQ_HOME, '/api/v1/content/toc?node=III': { node: { id: 'III', kind: 'part', title: 'Third Part (Tertia Pars)', children: [] } } });
    await fireEventAsync.press(await view.findByTestId('home-part-III'));
    const menu = await view.findByTestId('navigator-menu');
    await waitFor(() => expect(within(menu).getByTestId('navigator-title')).toHaveTextContent(/Third Part/));
    await view.unmountAsync();
  });
});

describe('before the API release (no /toc, no /daily): today\'s app exactly', () => {
  const homeOf = async (config: VerticalConfig) => {
    const { view, calls } = await boot(config, EC_ANSWERS);
    await view.findByTestId('native-home');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc'))).toBe(config !== EC_4DAA8A2));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const json = JSON.stringify(view.toJSON());
    await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
    const menu = await view.findByTestId('native-navigation-menu');
    const tabs = within(menu).getAllByRole('tab').map((t) => t.props.testID);
    const daily = calls.filter((c) => c.url.includes('/api/v1/content/daily') || c.url.includes('/api/aq/archive')).length;
    await view.unmountAsync();
    return { json, tabs, daily };
  };

  test('the EC Home and old menu render as at 4daa8a2: no daily row, no Devotionals or Daily Learning tabs, no daily request', async () => {
    const before = await homeOf(EC_4DAA8A2);
    const now = await homeOf(EC_NAV);
    expect(now.json).toBe(before.json);
    expect(now.tabs).toEqual(before.tabs);
    expect(now.tabs).toEqual(['native-navigation-tab-catalogue']);
    expect(now.json).not.toMatch(/native-home-daily/);
    expect(now.daily).toBe(0);
    expect(before.daily).toBe(0);
  });

  test('Aquinas without /toc keeps its daily rows and archive tabs (today\'s Aquinas app)', async () => {
    const { view } = await boot(AQ_NAV, AQ_ANSWERS);
    expect(await view.findByTestId('native-home')).toBeTruthy();
    expect(await view.findByTestId('native-home-daily-status')).toBeTruthy();
    await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
    const menu = await view.findByTestId('native-navigation-menu');
    expect(within(menu).getByTestId('native-navigation-tab-devotional')).toBeTruthy();
    expect(within(menu).getByTestId('native-navigation-tab-learning')).toBeTruthy();
    await view.unmountAsync();
  });
});
