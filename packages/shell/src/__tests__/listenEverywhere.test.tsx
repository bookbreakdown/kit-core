/**
 * Chunk 9c (spec continuous-bible-navigation, behaviour 11, acceptance 25–30): Listen everywhere, the paywall entry.
 * The shared `ListenButton` on every surface of both apps (Home rows, a book, a chapter, a summary, course lessons, a
 * Summa article, the devotional, Daily Learning, the dock), in each listen state (signed out, free, entitled, locked,
 * not narrated), a purchase that plays the remembered spot, the dock with no session, reading mode on, the engine
 * setup failure, and the builds without the navigator block left exactly as they were.
 */
import { act, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey } from '@libraryofages/kit-core';
import { AUDIO_START_ERROR, forceEngineSetupFailures } from '@libraryofages/player';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { routeStorageKey } from '../placeRestore';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import type { NativeStore as NativeStoreLike } from '../storeBilling';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.setTimeout(20000);

const vertical = (key: string, strip = false) => {
  const dir = `../../../../apps/cte/verticals/${key}`;
  const raw = require(`${dir}/vertical.json`);
  const consumer = raw.consumer && strip ? (({ navigator: _n, ...rest }) => rest)(raw.consumer) : raw.consumer;
  return parseVerticalConfig({ ...raw, ...(consumer ? { consumer } : {}), theme: require(`${dir}/theme.json`) });
};
const EC_NAV = vertical('ethiopiancanon');
const EC_OLD = vertical('ethiopiancanon', true);
const AQ_NAV = vertical('aquinas');
const SEVENTH = vertical('seventhfromadam');

const API = '/api/v1/content';
const TODAY = dailyDateKey(new Date());
const ed = (work: string, edition: string, action: string) => `${API}/works/${work}/editions/${edition}/${action}`;
const docRef = (kind: string, id: string, action = '') => `${API}/documents/${kind}/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

/** The fixture tree; `entitled` turns every locked item into entitled (a buyer's tree). */
function toc(entitled: boolean): unknown {
  const raw = JSON.parse(JSON.stringify(require('./fixtures/ec-toc.json')));
  const walk = (n: { listen?: { state: string; offerKey?: string }; children?: unknown[] }) => {
    if (entitled && n.listen?.state === 'locked') n.listen = { state: 'entitled' };
    (n.children as typeof n[] | undefined)?.forEach(walk);
  };
  walk(raw.root);
  return raw;
}
const UNLOCK = { 'ec-unlock': { key: 'ec-unlock', title: 'Unlock the full listening', body: 'One purchase.', cta: 'Unlock', dismiss: 'Not now', product_key: 'catalogue:ethiopiancanon' } };
function audio(id: string, title: string, tracks: number, locked = false) {
  return {
    offers: locked ? UNLOCK : [],
    playlist: { id, title, finishTrackIndex: null, tracks: Array.from({ length: tracks }, (_, i) => ({
      id: `${id}:${i + 1}`, index: i, title: `${title} ${i + 1}`, source: { kind: 'url', url: `cdn://${id}/${i + 1}.mp3` },
      durationSeconds: 100, backMatter: false, access: locked ? { state: 'locked', offerKey: 'ec-unlock' } : { state: 'free' },
    })) },
  };
}
const noAudio = (offers: unknown = []) => ({ offers, playlist: { id: 'none', title: 'none', finishTrackIndex: null, tracks: [] } });
const words = (title: string) => ({
  timing: { v: 2, granularity: 'word', revisionId: `rev:${title}`, audioSha256: null,
    tokens: [['Verse', 0, 0.8, '1:1', 0], ['one', 0.8, 1.6, '1:1', 1]] },
});
function doc(title: string, n: number, access: Record<string, unknown> = { state: 'free' }) {
  return {
    access, offers: access.state === 'locked' ? UNLOCK : [],
    document: { title, finishChapterIndex: null, revisionId: `rev:${title}`, chapters: Array.from({ length: n }, (_, i) => {
      const blocks = [{ markdown: `### {#${i + 1}}Chapter ${i + 1}`, path: `${i + 1}` }, { markdown: `{v:${i + 1}:1}Verse one.`, path: `${i + 1}:1` }];
      return { index: i, title: `Chapter ${i + 1}`, markdown: blocks.map((b) => b.markdown).join('\n\n'), wordCount: 3, blocks };
    }) },
  };
}

const FOUNDATION = {
  course: {
    id: 'foundation', title: 'Foundation', summary: 'What an Ethiopian Bible contains.', lessonCount: 3, recordedLessons: 3, audioMinutes: 21,
    access: { state: 'free' },
    lessons: [1, 2, 3].map((n) => ({ id: `foundation.${n}`, n, title: `Lesson ${n}`, document: { kind: 'lesson', id: `foundation.${n}` }, access: { state: 'free' } })),
  },
  offers: [],
};
const LOCKED_COURSE = {
  course: {
    id: 'canon-development', title: 'How the Canon Developed', summary: null, lessonCount: 2, recordedLessons: 0,
    access: { state: 'locked', offerKey: 'ec-unlock' },
    lessons: [1, 2].map((n) => ({ id: `canon-development.${n}`, n, title: `Lesson ${n}`, document: { kind: 'lesson', id: `canon-development.${n}` },
      access: { state: 'locked', offerKey: 'ec-unlock', label: 'Unlock this course to open the lesson.' } })),
  },
  offers: UNLOCK,
};

/** The EC answers: the fixture tree, Genesis free, Exodus locked unless `owned`, 1 Samuel's chapters not narrated. */
function ecAnswers(owned: boolean, withToc = true): Record<string, unknown> {
  return {
    ...EC_ANSWERS,
    ...(withToc ? { [`${API}/toc`]: toc(owned) } : {}),
    [`${API}/listening?mode=summary_then_book`]: { items: [] },
    [ed('bk_genesis', 'ed_v1-summary', 'audio')]: audio('ed_v1-summary', 'Genesis · Summary', 1),
    [ed('bk_genesis', 'ed_v1-brenton', 'audio')]: audio('ed_v1-brenton', 'Genesis', 50),
    [ed('bk_genesis', 'ed_v1-summary', 'document')]: doc('Genesis · Summary', 1),
    [ed('bk_genesis', 'ed_v1-brenton', 'document')]: doc('Genesis', 50),
    [ed('bk_exodus', 'ed_v2-summary', 'audio')]: audio('ed_v2-summary', 'Exodus · Summary', 1, !owned),
    [ed('bk_exodus', 'ed_v2-summary', 'document')]: doc('Exodus · Summary', 1),
    [ed('bk_exodus', 'ed_v2-brenton', 'audio')]: audio('ed_v2-brenton', 'Exodus', 40, !owned),
    [ed('bk_exodus', 'ed_v2-brenton', 'document')]: doc('Exodus', 40),
    [ed('bk_1-samuel', 'ed_v9-summary', 'audio')]: audio('ed_v9-summary', '1 Samuel · Summary', 1),
    [ed('bk_1-samuel', 'ed_v9-summary', 'document')]: doc('1 Samuel · Summary', 1),
    [ed('bk_1-samuel', 'ed_v9-brenton', 'audio')]: noAudio(),
    [ed('bk_1-samuel', 'ed_v9-brenton', 'document')]: doc('1 Samuel', 31),
    [`${API}/courses`]: require('./fixtures/ec-courses.json'),
    [`${API}/courses/foundation`]: FOUNDATION,
    [`${API}/courses/canon-development`]: LOCKED_COURSE,
    [docRef('lesson', 'foundation.1')]: doc('Lesson 1', 1),
    [docRef('lesson', 'foundation.1', 'audio')]: audio('lesson-foundation-1', 'Lesson 1', 1),
    [docRef('lesson', 'foundation.1', 'timing?track=0')]: words('Lesson 1'),
    [docRef('lesson', 'canon-development.1')]: doc('Lesson 1', 1, { state: 'locked', offerKey: 'ec-unlock', label: 'Unlock this course to open the lesson.' }),
    [docRef('lesson', 'canon-development.1', 'audio')]: noAudio(UNLOCK),
  };
}

const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
let seq = 0;
async function boot(config: VerticalConfig, answers: Record<string, unknown> | ((path: string) => unknown), opts: {
  entry?: string; kv?: ReturnType<typeof memoryKv>; session?: string | null; store?: NativeStoreLike; fetch?: typeof fetch;
} = {}) {
  const kv = opts.kv ?? memoryKv();
  const history = memoryHistory(opts.entry ?? '/');
  const engine = new FakeEngine();
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    session: { get: async () => opts.session ?? null, set: async () => {}, clear: async () => {} },
    fetch: opts.fetch ?? fixtureFetch(answers as Record<string, unknown>, calls), insets: { top: 24, bottom: 48 },
    ...(opts.store ? { nativeStore: opts.store } : {}),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `listen-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  if (config.consumer?.navigator && !opts.fetch) {
    await waitFor(() => expect(calls.some((c) => c.url.endsWith(`${API}/toc`))).toBe(true));
    await settle(10);
  }
  return { view, history, kv, engine, calls };
}
type Booted = Awaited<ReturnType<typeof boot>>;
const playedPlaylist = (b: Booted) => b.engine.loads.at(-1)?.ids[0]?.split(':')[0];

/** Open a reading route and wait for the app bar's Listen (reading mode on: the reader's own top bar stays hidden). */
async function barListen(b: Booted, path: string) {
  act(() => { b.history.push(path); });
  const bar = await b.view.findByTestId('reader-app-bar');
  return within(bar).getByTestId('reader-app-bar-listen');
}

async function expectWordFollowing(b: Booted) {
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => hostApi.onMessage!({ type: 'ready' }));
  await act(async () => { await b.engine.seekTo(1); });
  await waitFor(() => expect(hostApi.sent).toContainEqual(expect.objectContaining({ cmd: 'follow', word: 1 })));
}

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; forceEngineSetupFailures(0); });

describe('Ethiopian Bible: every reading surface shows Listen with reading mode on (check 25)', () => {
  test.each([
    ['a book (its first page)', '/read/bk_genesis/ed_v1-brenton', 'Genesis 1', 'ed_v1-brenton'],
    ['a chapter', '/read/bk_genesis/ed_v1-brenton?at=6', 'Genesis 6', 'ed_v1-brenton'],
    ['a summary', '/read/bk_genesis/ed_v1-summary', 'Genesis · Summary', 'ed_v1-summary'],
  ])('signed out, free: %s shows Listen in the app bar and one tap plays (check 27)', async (_what, path, title, playlist) => {
    const b = await boot(EC_NAV, ecAnswers(false));
    const listen = await barListen(b, path);
    // Reading mode is on: the reader's own top bar (with its actions) is hidden; the app bar's Listen is not.
    expect(b.view.queryByTestId('reader-action-listen')).toBeNull();
    expect(listen).toHaveTextContent(/Listen/);
    await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent(title));
    await fireEventAsync.press(listen);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe(playlist);
    expect(b.view.queryByTestId(/^shell-offer-/)).toBeNull();
    await b.view.unmountAsync();
  });

  test('locked: Exodus · Summary opens the purchase offer, never nothing, and plays nothing (check 26, first half)', async () => {
    const b = await boot(EC_NAV, ecAnswers(false));
    const listen = await barListen(b, '/read/bk_exodus/ed_v2-summary');
    await fireEventAsync.press(listen);
    expect(await b.view.findByTestId('shell-offer-ec-unlock')).toBeTruthy();
    expect(b.engine.st.playing).toBe(false);
    expect(listen).toHaveTextContent(/Listen/);
    await b.view.unmountAsync();
  });

  test('locked summary opens the designed offer directly and dismissal returns to the reader', async () => {
    const answers = ecAnswers(false);
    const b = await boot(EC_NAV, { ...answers,
      [ed('bk_exodus', 'ed_v2-summary', 'document')]: doc('Exodus · Summary', 1, { state: 'locked', offerKey: 'ec-unlock' }),
    }, { entry: '/read/bk_genesis/ed_v1-brenton?at=22' });
    try {
      await b.view.findByTestId('reader-app-bar-title');
      act(() => b.history.push('/read/bk_exodus/ed_v2-summary'));
      const offer = await b.view.findByTestId('shell-offer-full-screen');
      expect(within(offer).getByText('Exodus · Summary')).toBeTruthy();
      await fireEventAsync.press(within(offer).getByTestId('shell-offer-dismiss'));
      expect((await b.view.findByTestId('reader-app-bar-title')).props.children).toBe('Genesis 22');
      expect(b.engine.st.playing).toBe(false);
    } finally { await b.view.unmountAsync(); }
  });

  test('the Esther 1 free sample opens the reader and starts word sync even after sync was turned off', async () => {
    const answers = ecAnswers(false);
    const tree = answers[`${API}/toc`] as { root: any };
    function update(n: any) {
      if (n.id === 'ed_v1-summary') n.listen = { state: 'locked', offerKey: 'ec-unlock' };
      if (n.id === 'ed_v23-brenton#1') n.listen = { state: 'free' };
      n.children?.forEach(update);
    }
    update(tree.root);
    answers[ed('bk_esther', 'ed_v23-brenton', 'document')] = doc('Esther', 10);
    answers[ed('bk_esther', 'ed_v23-brenton', 'audio')] = audio('ed_v23-brenton', 'Esther', 1);
    answers[ed('bk_esther', 'ed_v23-brenton', 'timing?track=0')] = words('Esther');
    const kv = memoryKv();
    kv.map.set('ethiopiancanon:read-along:mode', 'off');
    const b = await boot(EC_NAV, answers, { kv });
    try {
      await waitFor(() => expect(b.view.getByTestId('listen-dock-subtitle')).toHaveTextContent('Genesis 1'));
      act(() => b.history.push('/read/bk_esther/ed_v23-brenton?at=2'));
      expect(b.engine.st.playing).toBe(false);
      await fireEventAsync.press(await b.view.findByTestId('reader-app-bar-listen'));
      const sample = await b.view.findByTestId('offer-sample');
      expect(sample).toHaveTextContent(/Listen to Esther 1 free/);
      await fireEventAsync.press(sample);
      await waitFor(() => expect(b.engine.st.playing).toBe(true));
      expect(playedPlaylist(b)).toBe('ed_v23-brenton');
      expect(b.engine.st.index).toBe(0);
      await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent('Esther 1'));
      await waitFor(() => expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration'));
      await expectWordFollowing(b);
    } finally { await b.view.unmountAsync(); }
  });

  test('a locked reader banner offers the actual free Genesis recording when billing is unavailable', async () => {
    const b = await boot(EC_NAV, ecAnswers(false), { entry: '/read/bk_exodus/ed_v2-brenton?at=22' });
    try {
      expect(await b.view.findByText('Unlock')).toBeTruthy();
      await fireEventAsync.press(b.view.getByTestId('reader-app-bar-listen'));
      const offer = await b.view.findByTestId('shell-offer-ec-unlock');
      for (const stat of ['100+', '1,900+', '80+']) expect(within(offer).getByText(stat)).toBeTruthy();
      expect(within(offer).queryByTestId('shell-store-buy')).toBeNull();
      expect(within(offer).getByText('Purchases are currently unavailable.')).toBeTruthy();
      expect(b.engine.st.playing).toBe(false);
      await fireEventAsync.press(within(offer).getByTestId('offer-sample'));
      await waitFor(() => expect(b.engine.st.playing).toBe(true));
      expect(playedPlaylist(b)).toBe('ed_v1-brenton');
      expect(b.engine.st.index).toBe(0);
      expect(b.view.queryByTestId('shell-offer-ec-unlock')).toBeNull();
      expect(b.history.current()).toContain('/read/bk_genesis/');
    } finally { await b.view.unmountAsync(); }
  });

  test('entitled: the same item plays directly with no offer', async () => {
    const b = await boot(EC_NAV, ecAnswers(true));
    await fireEventAsync.press(await barListen(b, '/read/bk_exodus/ed_v2-summary'));
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('ed_v2-summary');
    expect(b.view.queryByTestId('shell-offer-ec-unlock')).toBeNull();
    await b.view.unmountAsync();
  });

  test('not narrated: 1 Samuel 1 plays 1 Samuel · Summary and says so in one line (open question 6)', async () => {
    const b = await boot(EC_NAV, ecAnswers(true));
    await fireEventAsync.press(await barListen(b, '/read/bk_1-samuel/ed_v9-brenton?at=1'));
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('ed_v9-summary');
    expect(await b.view.findByTestId('reader-listen-message')).toHaveTextContent('1 Samuel 1 isn’t narrated yet. Playing 1 Samuel · Summary.');
    await b.view.unmountAsync();
  });

  test('not narrated, and the nearest narrated item is locked: the offer shows, with the line saying why', async () => {
    const b = await boot(EC_NAV, ecAnswers(false));
    await fireEventAsync.press(await barListen(b, '/read/bk_1-samuel/ed_v9-brenton?at=1'));
    expect(await b.view.findByTestId('shell-offer-ec-unlock')).toBeTruthy();
    expect(b.engine.st.playing).toBe(false);
    expect(b.view.getByTestId('reader-listen-message')).toHaveTextContent('1 Samuel 1 isn’t narrated yet.');
    await b.view.unmountAsync();
  });

  test('a purchase completed from the offer plays the remembered spot (check 26)', async () => {
    let owned = false;
    const user = { id: 9, name: 'Fixture Reader', email: 'reader@example.test', billing_customer_id: 'fixture-reader' };
    const product = { identifier: 'ethiopian_bible_unlock', priceString: '$9.99' };
    const store = {
      identify: jest.fn(async () => {}), product: jest.fn(async () => product),
      purchase: jest.fn(async () => 'completed' as const), restore: jest.fn(async () => {}),
    };
    const fetcher: typeof fetch = async (input, init) => {
      const route = new URL(String(input)).pathname;
      if (route === '/api/app/config') return new Response(JSON.stringify({ data: { revenuecat: { public_sdk_key: 'goog_fixture' } } }));
      if (route === '/api/user') return new Response(JSON.stringify({ data: user }));
      if (route === `${API}/offer`) {
        return new Response(JSON.stringify({ owned, offer: { product_key: 'catalogue:ethiopiancanon', title: 'Unlock the full listening',
          body: 'One purchase', store_product_ids: { play: 'ethiopian_bible_unlock' } } }));
      }
      if (route === '/api/ec/purchases/sync') {
        owned = true;
        return new Response(JSON.stringify({ data: { confirmed: true, message: 'Your unlock is active.' } }));
      }
      return fixtureFetch(ecAnswers(owned))(input, init);
    };
    const b = await boot(EC_NAV, {}, { session: 'fixture-token', store, fetch: fetcher });
    await waitFor(() => expect(b.view.queryByTestId('navigator-home')).toBeTruthy());
    // Listening elsewhere first: the remembered spot is Exodus · Summary, not what was playing.
    const listen = await barListen(b, '/read/bk_exodus/ed_v2-summary');
    await fireEventAsync.press(listen);
    const offer = await b.view.findByTestId('shell-offer-ec-unlock');
    expect(b.engine.st.playing).toBe(false);
    await fireEventAsync.press(await within(offer).findByTestId('shell-store-buy'));
    await waitFor(() => expect(store.purchase).toHaveBeenCalledWith(product));
    // The completion event (the store's reconciliation) loads and plays that spot; the offer closes.
    await waitFor(() => expect(b.engine.st.playing).toBe(true), { timeout: 8000 });
    expect(playedPlaylist(b)).toBe('ed_v2-summary');
    await waitFor(() => expect(b.view.queryByTestId('shell-offer-ec-unlock')).toBeNull());
    await b.view.unmountAsync();
  });

  test('the navigator block applies before /toc answers: the reader still shows Listen (gating, owner rule Dec 13)', async () => {
    const b = await boot(EC_NAV, ecAnswers(false, false), { entry: '/read/bk_genesis/ed_v1-brenton' });
    const bar = await b.view.findByTestId('reader-app-bar');
    expect(within(bar).getByTestId('reader-app-bar-listen')).toHaveTextContent(/Listen/);
    expect(b.view.queryByTestId('listen-dock')).toBeNull();
    await b.view.unmountAsync();
  });
});

describe('the dock (check 28)', () => {
  test('empty storage, no session: Home shows a "Listen" entry for the current item; one tap plays it', async () => {
    const b = await boot(EC_NAV, ecAnswers(false));
    await b.view.findByTestId('navigator-home');
    const dock = await b.view.findByTestId('listen-dock');
    expect(dock).toHaveTextContent(/Listen/);
    expect(b.view.getByTestId('listen-dock-subtitle')).toHaveTextContent('Genesis · Summary');
    expect(b.view.queryByTestId('mini-player')).toBeNull();
    await fireEventAsync.press(dock);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    // With a session the mini player takes the place.
    await waitFor(() => expect(b.view.getByTestId('mini-player')).toBeTruthy());
    expect(b.view.queryByTestId('listen-dock')).toBeNull();
    await b.view.unmountAsync();
  });

  test('the pinned invitation disappears during playback and resumes paused narration', async () => {
    const b = await boot(EC_NAV, ecAnswers(false), { entry: '/read/bk_genesis/ed_v1-brenton?at=6' });
    const banner = await b.view.findByTestId('reader-app-bar-listen');
    await waitFor(() => expect(banner).toHaveTextContent(/Listen to Genesis 6/));
    await fireEventAsync.press(banner);
    await waitFor(() => expect(b.view.queryByTestId('reader-app-bar-listen')).toBeNull());
    await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    const resume = await b.view.findByTestId('reader-app-bar-listen');
    expect(resume).toHaveTextContent(/Resume Genesis 6/);
    await fireEventAsync.press(resume);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(b.engine.st.index).toBe(5);
    await b.view.unmountAsync();
  });
});

describe('courses (check 29)', () => {
  test('signed out: the course page marks each narrated lesson with its length and carries Listen; Foundation lesson 1 shows Listen untouched and one tap plays', async () => {
    const b = await boot(EC_NAV, ecAnswers(false), { entry: '/courses/foundation' });
    const page = await b.view.findByTestId('shell-screen-course');
    await within(page).findByTestId('shell-lesson-foundation.1-listen');
    for (const n of [1, 2, 3]) {
      expect(within(page).getByTestId(`shell-lesson-foundation.${n}`)).toHaveTextContent(/Narrated · about 7 min/);
      expect(within(page).getByTestId(`shell-lesson-foundation.${n}-listen`)).toBeTruthy();
    }
    act(() => { b.history.push('/read-document/lesson/foundation.1'); });
    const bar = await b.view.findByTestId('reader-app-bar');
    const listen = within(bar).getByTestId('reader-app-bar-listen');
    expect(listen).toHaveTextContent(/Listen/);
    expect(b.engine.st.playing).toBe(false);
    await fireEventAsync.press(listen);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('lesson-foundation-1');
    await expectWordFollowing(b);
    expect(b.view.queryByTestId(/^shell-offer-/)).toBeNull();
    await b.view.unmountAsync();
  });

  test('a locked course lesson: Listen on the course page opens the offer, and the lesson’s page is the offer', async () => {
    const b = await boot(EC_NAV, ecAnswers(false), { entry: '/courses/canon-development' });
    const page = await b.view.findByTestId('shell-screen-course');
    await fireEventAsync.press(await within(page).findByTestId('shell-lesson-canon-development.1-listen'));
    expect(await b.view.findByTestId('shell-offer-ec-unlock')).toBeTruthy();
    await fireEventAsync.press(b.view.getByTestId('shell-offer-dismiss'));
    act(() => { b.history.push('/read-document/lesson/canon-development.1'); });
    // The lesson's page is the offer itself, under the reader's header; its Listen is the free sample.
    expect(await b.view.findByTestId('shell-reader-locked')).toBeTruthy();
    expect(b.view.getByTestId('reader-app-bar-menu')).toBeTruthy();
    expect(await b.view.findByTestId('shell-offer-ec-unlock')).toBeTruthy();
    expect(b.view.queryByTestId('reader-locked-listen')).toBeNull();
    expect(b.view.queryByTestId('listen-dock')).toBeNull();
    expect(b.engine.st.playing).toBe(false);
    await b.view.unmountAsync();
  });
});

describe('Home rows use the shared ListenButton', () => {
  test('Today\'s reading on an item without narration plays the nearest one and says so', async () => {
    const b = await boot(EC_NAV, { ...ecAnswers(true), [`${API}/daily?date=${TODAY}`]: { item: {
      date: TODAY, key: 'k', title: '1 Samuel 1', dateLabel: 'Today', eyebrow: 'Today’s reading',
      document: { kind: 'tree', id: 'ed_v9-brenton#1', path: '1' }, audio: null,
    } } });
    const row = await b.view.findByTestId('home-today-listen');
    await fireEventAsync.press(row);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('ed_v9-summary');
    // The row opened the reader: the line moves with it.
    expect(await b.view.findByTestId('reader-listen-message')).toHaveTextContent('1 Samuel 1 isn’t narrated yet. Playing 1 Samuel · Summary.');
    await b.view.unmountAsync();
  });
});

describe('engine setup failure (check 30)', () => {
  test('a readable error, and the next tap retries and plays', async () => {
    const b = await boot(EC_NAV, ecAnswers(false));
    const listen = await barListen(b, '/read/bk_genesis/ed_v1-brenton?at=2');
    forceEngineSetupFailures(1);
    await fireEventAsync.press(listen);
    expect(await b.view.findByTestId('reader-listen-message')).toHaveTextContent(AUDIO_START_ERROR);
    expect(b.engine.st.playing).toBe(false);
    await settle(10);
    await fireEventAsync.press(within(b.view.getByTestId('reader-app-bar')).getByTestId('reader-app-bar-listen'));
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    await waitFor(() => expect(b.view.queryByTestId('reader-listen-message')).toBeNull());
    await b.view.unmountAsync();
  });
});

describe('Aquinas: the devotional, Daily Learning and a Summa article show Listen (check 25)', () => {
  const AQ = {
    ...AQ_ANSWERS,
    [`${API}/toc`]: require('./fixtures/aq-toc.json'),
    [`${API}/toc?node=I.2`]: require('./fixtures/aq-toc-node-I.2.json'),
    [ed('bk_summa-theologiae', 'ed_summa-theologiae-1920', 'document?unit=I.2.3')]: doc('ST I, q. 2, a. 3', 1),
    [ed('bk_summa-theologiae', 'ed_summa-theologiae-1920', 'audio?unit=I.2.3')]: audio('summa-I.2.3', 'ST I, q. 2, a. 3', 1),
    [docRef('devotional', 'advent-15')]: doc('The gift has a giver', 1),
    [docRef('devotional', 'advent-15', 'audio')]: audio('devotional-advent-15', 'The gift has a giver', 1),
    [docRef('devotional', 'advent-15', 'timing?track=0')]: words('The gift has a giver'),
    [docRef('learning', 'advent-15')]: doc('Who lives the human life of Christ?', 1),
    [docRef('learning', 'advent-15', 'audio')]: noAudio({ 'catalogue:aquinas': { key: 'catalogue:aquinas', title: 'Unlock Aquinas', body: 'One purchase.' } }),
    [ed('bk_summa-theologiae', 'ed_summa-theologiae-1920', 'document?unit=I.2.1')]: doc('ST I, q. 2, a. 1', 1),
    [ed('bk_summa-theologiae', 'ed_summa-theologiae-1920', 'audio?unit=I.2.1')]: audio('summa-I.2.1', 'ST I, q. 2, a. 1', 1),
  };
  test.each([true, false])('Summa article browsing keeps the original narration and transport (playing=%s)', async (playing) => {
    const work = 'bk_summa-theologiae';
    const edition = 'ed_summa-theologiae-1920';
    const kv = memoryKv();
    const path = `/read/${work}/${edition}?unit=I.2.3`;
    kv.map.set(routeStorageKey('aquinas'), JSON.stringify({ v: 1, path }));
    const b = await boot(AQ_NAV, AQ, { kv });
    try {
      const listen = await b.view.findByTestId('reader-app-bar-listen');
      expect(b.engine.st.playing).toBe(false);
      await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent(/Whether God exists/));
      expect(b.view.getByTestId('reader-home')).toBeTruthy();
      await fireEventAsync.press(listen);
      await waitFor(() => expect(b.engine.st.playing).toBe(true));
      if (!playing) await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
      const seconds = b.engine.st.positionSeconds;
      const browse = async () => {
        await fireEventAsync.press(b.view.getByTestId('reader-app-bar-menu'));
        const menu = within(await b.view.findByTestId('navigator-menu'));
        expect(menu.getByRole('button', { name: 'Home' })).toBeTruthy();
        expect(menu.getByRole('button', { name: 'Courses' })).toBeTruthy();
        await fireEventAsync.press(await menu.findByTestId('navigator-row-I.2.1'));
        await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent(/q\. 2, a\. 1/));
      };
      await browse();
      expect(playedPlaylist(b)).toBe('summa-I.2.3');
      expect(b.engine.st).toMatchObject({ playing, positionSeconds: seconds });
      await fireEventAsync.press(await b.view.findByTestId('reader-reconnect'));
      await waitFor(() => expect(b.history.current()).toContain('unit=I.2.3'));
      expect(b.engine.st).toMatchObject({ playing, positionSeconds: seconds });
      await browse();
      await fireEventAsync.press(await b.view.findByTestId('reader-play-here'));
      await waitFor(() => expect(playedPlaylist(b)).toBe('summa-I.2.1'));
      expect(b.engine.st.playing).toBe(true);
      expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration');
    } finally { await b.view.unmountAsync(); }
  });

  test('the devotional plays at once; Daily Learning with locked audio opens the offer', async () => {
    const b = await boot(AQ_NAV, AQ);
    const devotional = await barListen(b, '/read-document/devotional/advent-15');
    expect(b.engine.st.playing).toBe(false);
    await fireEventAsync.press(devotional);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('devotional-advent-15');
    await expectWordFollowing(b);
    expect(b.view.queryByTestId('reader-app-bar-listen')).toBeNull();
    await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    const learning = await barListen(b, '/read-document/learning/advent-15');
    await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent('Who lives the human life of Christ?'));
    await fireEventAsync.press(learning);
    const offer = await b.view.findByTestId('shell-offer-catalogue:aquinas');
    expect(within(offer).getByText('250+')).toBeTruthy();
    await fireEventAsync.press(await within(offer).findByTestId('offer-sample'));
    await waitFor(() => expect(playedPlaylist(b)).toBe('summa-I.2.3'));
    expect(b.engine.st.playing).toBe(true);
    await waitFor(() => expect(b.history.current()).toContain('unit=I.2.3'));
    await b.view.unmountAsync();
  });

  test('a complete sample note offers more separately and Back to Narration dismisses it without playing', async () => {
    const rev = 'rev:ST I, q. 2, a. 3';
    const key = 'catalogue:aquinas';
    const b = await boot(AQ_NAV, {
      ...AQ,
      [ed('bk_summa-theologiae', 'ed_summa-theologiae-1920', 'annotations?unit=I.2.3')]: {
        revisionId: rev, offers: { [key]: { key, title: 'Full edition', body: 'One purchase.' } },
        annotations: [{ id: 'motion', category: 'misreading', title: 'Motion means more than moving',
          body: 'Motion includes change.', audioUrl: null, access: { state: 'free', offerKey: key },
          anchor: { editionRevisionId: rev, path: '1:1' } }],
      },
    });
    try {
      await fireEventAsync.press(await barListen(b, '/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.3'));
      await waitFor(() => expect(b.engine.st.playing).toBe(true));
      act(() => hostApi.onMessage!({ type: 'ready' }));
      const open = () => act(() => { hostApi.onMessage!({ type: 'note', id: 'motion' }); });
      open();
      expect(await b.view.findByText('Annotation')).toBeTruthy();
      expect(b.view.getByText('Motion includes change.')).toBeTruthy();
      expect(b.view.queryByText('One purchase.')).toBeNull();
      expect(b.view.getByTestId('note-edition')).toBeTruthy();
      await waitFor(() => expect(b.engine.st.playing).toBe(false));
      await fireEventAsync.press(await b.view.findByTestId('reader-reconnect'));
      expect(b.view.queryByTestId('reader-note')).toBeNull();
      expect(b.engine.st.playing).toBe(false);
      expect(playedPlaylist(b)).toBe('summa-I.2.3');
      open();
      await fireEventAsync.press(b.view.getByTestId('reader-note-scrim'));
      expect(b.view.queryByTestId('reader-note')).toBeNull();
    } finally { await b.view.unmountAsync(); }
  });

  test('a Summa article shows Listen with reading mode on, and it plays', async () => {
    const b = await boot(AQ_NAV, AQ);
    const listen = await barListen(b, '/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.1');
    expect(b.view.queryByTestId('reader-action-listen')).toBeNull();
    await fireEventAsync.press(listen);
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(playedPlaylist(b)).toBe('summa-I.2.1');
    expect(b.view.queryByTestId('reader-app-bar-listen')).toBeNull();
    await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    expect(await b.view.findByTestId('reader-app-bar-listen')).toHaveTextContent(/Resume.*Article 1/);
    await b.view.unmountAsync();
  });
});

describe('regression: builds without the navigator block are unchanged', () => {
  test.each([
    ['Seventh from Adam', SEVENTH],
    ['Ethiopian Bible without the block', EC_OLD],
  ])('%s: no app bar, no Listen dock, the reader keeps its own actions', async (_name, config) => {
    const b = await boot(config, ecAnswers(false), { entry: '/read/bk_genesis/ed_v1-brenton' });
    await b.view.findByTestId('shell-screen-reader');
    await settle(20);
    expect(b.view.queryByTestId('reader-app-bar')).toBeNull();
    expect(b.view.queryByTestId('listen-dock')).toBeNull();
    expect(b.view.queryByTestId('reader-player-dock')).toBeNull();
    act(() => { b.history.push('/'); });
    await settle(20);
    expect(b.view.queryByTestId('listen-dock')).toBeNull();
    await b.view.unmountAsync();
  });
});
