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
async function boot(key: 'ethiopiancanon' | 'aquinas', kv = memoryKv(), entry = '/courses/study') {
  const dir = `../../../../apps/cte/verticals/${key}`;
  const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
  const history = memoryHistory(entry);
  const engine = new FakeEngine();
  hostApi.onMessage = null;
  hostApi.sent = [];
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    fetch: fixtureFetch(fixtures),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `course-${++bootNumber}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, kv, engine };
}

const reportPage = async (page: number, path: string) => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page, count: 3, offsetPct: page * 50, anchor: path });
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
