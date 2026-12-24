import { Image, Platform, StyleSheet } from 'react-native';
import { fireEvent, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig } from '../config';
import { nowPlayingStorageKey, routeStorageKey } from '../placeRestore';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { AQ_ANSWERS, FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

/**
 * The phone's main Today view. It must keep opening with the approved branded hero (it was rebuilt without it once),
 * with listening to the Summa first.
 */
const dir = '../../../../apps/cte/verticals/aquinas';
const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
const TODAY = dailyDateKey(new Date());
const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
const API = '/api/v1/content';
const DAILY = `${API}/daily?date=${TODAY}&timezone=${zone}`;
const daily = require('./fixtures/aq-daily.json');
const SUMMA = `${API}/works/bk_summa-theologiae/editions/ed_summa-theologiae-1920`;
const audio = (article: string) => ({
  offers: [],
  playlist: { id: `ed_summa-theologiae-1920:${article}`, title: `Article ${article}`, finishTrackIndex: null, tracks: [{
    id: `t:${article}`, index: 0, title: `ST ${article}`, source: { kind: 'url', url: `cdn://${article}.mp3` },
    durationSeconds: 100, backMatter: false, access: { state: 'free' },
  }] },
});
const answers: Record<string, unknown> = {
  ...AQ_ANSWERS,
  [`${API}/toc`]: require('./fixtures/aq-toc.json'),
  [`${API}/toc?node=I.1`]: require('./fixtures/aq-toc-node-I.1.json'),
  [`${API}/toc?node=I.2`]: require('./fixtures/aq-toc-node-I.2.json'),
  [`${API}/courses`]: require('./fixtures/aq-courses.json'),
  [DAILY]: { ...daily, item: { ...daily.item, date: TODAY } },
  [`${SUMMA}/audio?unit=I.1.1`]: audio('I.1.1'),
};
const ART = 'data:image/jpeg;base64,APPART';
let seq = 0;

async function boot({ served = answers, entry = '/', kv = memoryKv(), top = 0, token = null as string | null } = {}) {
  const history = memoryHistory(entry);
  const engine = new FakeEngine();
  const host: ShellHost = {
    platform: 'ios', appVersion: '1.0', kv, consumerArtwork: ART, insets: { top, bottom: 0 },
    session: { get: async () => token, set: async () => {}, clear: async () => {} },
    history, engineFactory: () => engine, hostComponent: FakeHost, fetch: fixtureFetch(served),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `today-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, engine, kv, home: await view.findByTestId('aquinas-today') };
}

const family = (node: { props: { style?: unknown } }) => (StyleSheet.flatten(node.props.style as never) as { fontFamily?: string }).fontFamily;
const portraits = (view: Awaited<ReturnType<typeof boot>>['view']) =>
  view.UNSAFE_queryAllByType(Image).filter((image) => image.props.source?.uri === ART);

beforeEach(() => { jest.replaceProperty(Platform, 'OS', 'ios'); });
afterEach(() => { jest.restoreAllMocks(); });

test.each([['every request answers', answers], ['nothing answers', {}]])(
  'the native home always renders the branded hero: %s', async (_name, served) => {
    const { view, home } = await boot({ served });
    expect(within(home).getByText('Learn Thomas Aquinas')).toBeTruthy();
    expect(within(home).getByText('Clear Text Editions')).toBeTruthy();
    const hero = within(home).getByTestId('consumer-hero');
    expect(family(within(hero).getByRole('header', { name: 'Study with\nThomas Aquinas' }))).toBe('Georgia');
    expect(within(hero).getByText('Listen to the Summa')).toBeTruthy();
    expect(within(hero).getByRole('button', { name: 'Listen' })).toBeTruthy();
    expect(within(hero).getByRole('link', { name: 'Explore the Summa' })).toBeTruthy();
    expect(within(hero).getByText('Carlo Crivelli · Saint Thomas Aquinas, 1476')).toBeTruthy();
    expect(portraits(view)).toHaveLength(1);
    await view.unmountAsync();
  });

test('iOS headings are set in Georgia, the Summa parts read as questions and the free course sits with the courses', async () => {
  const { view, history, home } = await boot();
  const devotional = await within(home).findByTestId('native-home-daily-devotional');
  expect(family(within(devotional).getByText('The gift has a giver'))).toBe('Georgia');
  expect(family(within(home).getByRole('header', { name: 'Explore the library' }))).toBe('Georgia');
  expect(await within(home).findByTestId('home-part-I')).toHaveTextContent(/119 questions/);
  await fireEventAsync.press(within(home).getByTestId('today-free-course'));
  expect(history.current()).toBe('/courses/course-aquinas-how-to-read-the-summa');
  await view.unmountAsync();
});

test('scrolled text stays below the status bar', async () => {
  const { view, home } = await boot({ top: 47 });
  expect(StyleSheet.flatten(view.getByTestId('aquinas-today-safe').props.style).paddingTop).toBe(47);
  expect(StyleSheet.flatten(home.props.contentContainerStyle).paddingTop).toBeUndefined();
  await view.unmountAsync();
});

// The head runs from about 175 to 390 down the 1060-high painting. Phone widths are less the page margins.
test.each([339, 354, 376, 394, 664])('the %i-wide hero shows the whole face, with headroom', async (width) => {
  const { view, home } = await boot();
  const art = within(home).getByTestId('consumer-hero-art');
  fireEvent(art, 'layout', { nativeEvent: { layout: { width, height: 0, x: 0, y: 0 } } });
  const image = portraits(view)[0];
  const { top, height } = StyleSheet.flatten(image.props.style) as { top: number; height: number };
  expect(height).toBeCloseTo(width * 1060 / 707);
  const band = StyleSheet.flatten(view.getByTestId('consumer-hero-art').props.style).height as number;
  const painting = (y: number) => y * 1060 / height;
  expect(painting(-top)).toBeLessThanOrEqual(165);
  expect(painting(-top + band)).toBeGreaterThanOrEqual(400);
  await view.unmountAsync();
});

test.each([['with the tree', answers], ['before the tree answers', { [`${SUMMA}/audio?unit=I.1.1`]: audio('I.1.1') }]])(
  'a guest hears the free first article on the first tap, never the offer (%s)', async (_name, served) => {
    const { view, history, engine, home } = await boot({ served });
    await new Promise((r) => setTimeout(r, 30));
    await fireEventAsync.press(within(home).getByTestId('consumer-hero-listen'));
    await waitFor(() => expect(engine.st.playing).toBe(true));
    expect(engine.loads.at(-1)!.ids).toEqual(['t:I.1.1']);
    expect(history.current()).toContain('/read/bk_summa-theologiae/ed_summa-theologiae-1920');
    expect(view.queryByTestId('shell-offer-catalogue:aquinas')).toBeNull();
    await view.unmountAsync();
  });

test.each([['guest', null, 'I.1.1'], ['unlocked', 'fixture-token', 'I.4.1']])(
  'a returning %s listener continues the article the player restored', async (_who, token, article) => {
    const kv = memoryKv();
    const served = { ...answers, [`${SUMMA}/audio?unit=${article}`]: audio(article) };
    kv.map.set(nowPlayingStorageKey('aquinas'), JSON.stringify({ v: 1, playlistId: `ed_summa-theologiae-1920:${article}`,
      playlistRef: { kind: 'edition', workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', unit: article },
      trackId: `t:${article}`, trackIndex: 0, positionSeconds: 42, rate: 1, savedAt: Date.now() }));
    kv.map.delete(routeStorageKey('aquinas'));
    const { view, engine, home } = await boot({ served, kv, token });
    const button = await within(home).findByRole('button', { name: 'Continue listening' });
    expect(within(home).getByTestId('consumer-hero-resume')).toHaveTextContent(`Article ${article}`);
    await fireEventAsync.press(button);
    await waitFor(() => expect(engine.st.playing).toBe(true));
    expect(engine.st.positionSeconds).toBe(42);
    expect(engine.loads.at(-1)!.ids).toEqual([`t:${article}`]);
    expect(view.queryByTestId('shell-offer-catalogue:aquinas')).toBeNull();
    await view.unmountAsync();
  });

test.each(['/daily?day=2026-12-16', '/daily?archive=learning'])('the hero stays off %s', async (entry) => {
  const { view } = await boot({ entry });
  expect(view.queryByTestId('consumer-hero')).toBeNull();
  expect(portraits(view)).toHaveLength(0);
  await view.unmountAsync();
});

test('missing parts and a failed archive are one compact notice each, with retry', async () => {
  const { scripture, devotional, learning, ...item } = daily.item;
  const { view, home } = await boot({ served: { ...AQ_ANSWERS, [DAILY]: { item: { ...item, date: TODAY }, offers: {} } } });
  await waitFor(() => expect(within(home).getByText('Scripture, Daily Learning and Daily Devotional are unavailable for this date.')).toBeTruthy());
  await waitFor(() => expect(within(home).getAllByText('Couldn’t load previous days.')).toHaveLength(1));
  expect(within(home).getByText('View all lessons')).toBeTruthy();
  expect(within(home).getByText('View all devotionals')).toBeTruthy();
  expect(within(home).getAllByRole('link', { name: 'Try again' }).length).toBeGreaterThan(0);
  await view.unmountAsync();
});
