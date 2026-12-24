import { act, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

const api = '/api/v1/content';
const courseId = 'study';
const offerKey = 'course-unlock';
const numbers = [1, 2, 4, 6, 8, 9];
const modules = numbers.map((n) => {
  const id = `${courseId}.${n}`;
  return { id, title: `Lesson ${n}`, n, document: { kind: 'lesson', id }, access: { state: 'free' } };
});
const book = (index: number) => {
  const { title, id } = modules[index];
  const blocks = ['1', '2', '3'].map((path) => ({ path: `L${path}`, markdown: `{#L${path}} ${title} paragraph ${path}.` }));
  return { access: { state: 'free' }, offers: [], document: { title, revisionId: `rev:${id}`, finishChapterIndex: null,
    chapters: [{ index: 0, title, blocks, markdown: blocks.map((block) => block.markdown).join('\n\n'), wordCount: 12 }] } };
};
const ids = modules.map(({ id }) => id);
const catalogue = { id: courseId, title: 'Study', lessonCount: 6, moduleIds: ids, openModuleIds: ids, access: { state: 'free' } };
const premium = { id: 'premium', title: 'Premium study', lessonCount: 1, moduleIds: ['premium.1'], openModuleIds: [],
  access: { state: 'locked', label: 'Unlock this course.', offerKey } };
const offer = { key: offerKey, title: 'Unlock this course', body: 'One purchase.', cta: 'Unlock', dismiss: 'Not now' };
const fixtures = {
  [`${api}/courses`]: { courses: [catalogue, premium] },
  [`${api}/courses/${courseId}`]: { course: { ...catalogue, lessons: modules }, offers: [] },
  [`${api}/courses/premium`]: { course: { ...premium, lessons: [{ ...modules[0], id: 'premium.1',
    document: { kind: 'lesson', id: 'premium.1' }, access: premium.access }] }, offers: { [offerKey]: offer } },
  [`${api}/documents/lesson/premium.1`]: { access: premium.access, offers: { [offerKey]: offer },
    document: { title: 'Premium module', revisionId: 'locked', finishChapterIndex: null, chapters: [] } },
  ...Object.fromEntries(modules.map(({ id }, i) => [`${api}/documents/lesson/${id}`, book(i)])),
};

let bootNumber = 0;
async function boot(key: 'ethiopiancanon' | 'aquinas', kv = memoryKv(), entry = '/courses/study', server?: { token: string; fetch: typeof fetch }) {
  const dir = `../../../../apps/cte/verticals/${key}`;
  const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
  const history = memoryHistory(entry);
  const engine = new FakeEngine();
  hostApi.onMessage = null;
  hostApi.sent = [];
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    session: { get: async () => server?.token ?? null, set: async () => {}, clear: async () => {} },
    fetch: server?.fetch ?? fixtureFetch(fixtures),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `course-${++bootNumber}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, kv, engine };
}

const reportPage = async (page: number, path: string) => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page, count: 3, offsetPct: page * 50, anchor: path, user: true });
});

test.each(['ethiopiancanon', 'aquinas'] as const)('%s shows six modules, completes by confirmation, and reopens module three at its saved place', async (key) => {
  const app = await boot(key);
  expect(await app.view.findByText('Module 1 of 6')).toBeTruthy();
  const open = async (module: typeof modules[number]) => {
    await fireEventAsync.press(await app.view.findByTestId(`shell-lesson-${module.id}`));
    await app.view.findByTestId('fake-host');
  };
  for (const module of modules.slice(0, 2)) {
    await open(module);
    await reportPage(0, 'L1');
    expect(app.view.queryByTestId('course-complete-module')).toBeNull();
    expect(app.engine.loads).toHaveLength(0);
    await reportPage(2, 'L3');
    await fireEventAsync.press(await app.view.findByTestId('course-complete-module'));
    expect(await app.view.findByText('Module completed')).toBeTruthy();
    await act(async () => { app.history.back(); });
  }
  await open(modules[2]);
  await reportPage(1, 'L2');
  await act(async () => { app.history.back(); });
  expect(await app.view.findByText('Module 3 of 6')).toBeTruthy();
  expect(await app.view.findByText('2 of 6 completed')).toBeTruthy();
  expect(app.view.getAllByText(/Completed$/)).toHaveLength(2);
  await app.view.unmountAsync();

  const again = await boot(key, app.kv, '/courses');
  const card = await again.view.findByText('Module 3 of 6');
  expect(card).toBeTruthy();
  await fireEventAsync.press(await again.view.findByTestId('course-continue'));
  expect(again.history.current()).toBe('/read-document/lesson/study.4');
  await again.view.findByTestId('fake-host');
  await act(async () => { hostApi.onMessage!({ type: 'ready' }); });
  await waitFor(() => expect(hostApi.sent).toContainEqual(expect.objectContaining({ cmd: 'goToAnchor', path: 'L2' })));
  expect(again.engine.loads).toHaveLength(0);
  await again.view.unmountAsync();
});

const lessonRoute = '/read-document/lesson/study.4';
const stored = (kv: ReturnType<typeof memoryKv>) => Object.assign({}, ...[...kv.map].filter(([k]) => k.includes('progress-sync:v1:'))
  .map(([, v]) => JSON.parse(v).records)) as Record<string, { value: unknown }>;

test('a guest who only opens a lesson leaves a visit, not a place; turning a page saves the place', async () => {
  const app = await boot('ethiopiancanon', undefined, lessonRoute);
  await app.view.findByTestId('fake-host');
  await reportPage(0, 'L1');
  await act(async () => { await new Promise((r) => setTimeout(r, 2300)); });
  expect(Object.keys(stored(app.kv))).toEqual(['course|study.4']);
  await reportPage(1, 'L2');
  await app.view.unmountAsync();
  await waitFor(() => expect(stored(app.kv)['reading|lesson:study.4']?.value).toEqual(expect.objectContaining({ pageIndex: 1 })));
}, 15000);

test('signed in, a lesson opened before the sync answers keeps the account place and goes there', async () => {
  const place = { kind: 'reading', key: 'lesson:study.4', updated_at: Date.now() - 60_000,
    value: { chapterIndex: 0, pageIndex: 2, offsetPct: 100, anchor: { editionRevisionId: 'rev:study.4', path: 'L3' } } };
  const pushed: Array<{ kind: string }> = [];
  const answers = fixtureFetch({ ...fixtures, '/api/user': { data: { id: 42, name: 'Reader', email: 'reader@example.test' } },
    '/api/app/config': { data: { business: { modules: { progress_sync: true } } } } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!new URL(String(input)).pathname.endsWith('/api/sync/progress')) return answers(input, init);
    if (init?.method === 'PUT') {
      const { records } = JSON.parse(String(init.body));
      pushed.push(...records);
      return new Response(JSON.stringify({ data: { records, rejected: [] } }));
    }
    await new Promise((r) => setTimeout(r, 4000));
    return new Response(JSON.stringify({ data: { records: [place], cursor: '1' } }));
  }) as typeof globalThis.fetch;
  const app = await boot('ethiopiancanon', undefined, lessonRoute, { token: 'fixture', fetch });
  await waitFor(() => expect(app.view.queryByTestId('fake-host')).not.toBeNull(), { timeout: 8000 });
  await act(async () => {
    hostApi.onMessage!({ type: 'ready' });
    hostApi.onMessage!({ type: 'page', page: 0, count: 3, offsetPct: 0, anchor: 'L1' });
  });
  await waitFor(() => expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: 'L3' }), { timeout: 8000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 2300)); });
  await app.view.unmountAsync();
  expect(pushed.filter(({ kind }) => kind === 'reading')).toEqual([]);
  expect(pushed.some(({ kind }) => kind === 'course')).toBe(true);
}, 30000);

test('premium modules stay visible and a locked reader cannot mark them complete', async () => {
  const { view } = await boot('ethiopiancanon', undefined, '/courses/premium');
  const course = await view.findByTestId('shell-screen-course');
  expect(await within(course).findByText('Module 1 of 1')).toBeTruthy();
  await fireEventAsync.press(await within(course).findByTestId('shell-lesson-premium.1'));
  expect(await view.findByTestId('shell-reader-locked')).toBeTruthy();
  expect(view.queryByTestId('course-complete-module')).toBeNull();
  await view.unmountAsync();
});

test('Aquinas opens a module silently and routes locked taps directly to its offer', async () => {
  const app = await boot('aquinas');
  const row = await app.view.findByTestId('shell-lesson-study.1');
  expect(app.view.queryByTestId('shell-lesson-study.1-listen')).toBeNull();
  await fireEventAsync.press(row);
  await app.view.findByTestId('fake-host');
  expect(app.engine.loads).toHaveLength(0);
  expect(app.view.getByTestId('reader-app-bar-listen')).toBeTruthy();
  await app.view.unmountAsync();
  const locked = await boot('aquinas', undefined, '/courses/premium');
  await fireEventAsync.press(await locked.view.findByTestId('shell-lesson-premium.1'));
  expect(await locked.view.findByTestId('shell-offer-' + offerKey)).toBeTruthy();
  expect(locked.history.current()).toBe('/courses/premium');
  expect(locked.engine.loads).toHaveLength(0);
  await locked.view.unmountAsync();
});
