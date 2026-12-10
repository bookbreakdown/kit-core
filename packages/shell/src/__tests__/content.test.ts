import { ContentError, createContentClient } from '../content';
import { EC_ANSWERS as answers, fixtureRequest } from './helpers';

test('the real content API answers read as kit shapes', async () => {
  const c = createContentClient(fixtureRequest(answers));
  const cat = await c.catalogue();
  expect(cat.vertical).toBe('ethiopiancanon');
  expect(cat.works[0]).toEqual({ id: 'bk_genesis', title: 'Genesis' });
  const work = await c.work('bk_genesis');
  expect(work.work.defaultEditionId).toBe('ed_v1-brenton');
  expect(work.work.editions.map((e) => e.kind)).toContain('summary');
  const doc = await c.document('bk_genesis', 'ed_v1-brenton');
  expect(doc.document.chapters).toHaveLength(2);
  expect(doc.document.chapters[0].markdown.startsWith('### {#1}Chapter 1')).toBe(true);
  expect(doc.access.state).toBe('free');
  const notes = await c.annotations('bk_genesis', 'ed_v1-brenton');
  expect(notes.annotations[0]).toMatchObject({ id: '1', anchor: { path: '1:1' }, title: 'Genesis opens the Orit' });
  const audio = await c.audio('bk_genesis', 'ed_v1-brenton');
  expect(audio.playlist.tracks[0]).toMatchObject({ index: 0, title: 'Genesis · Chapter 1', access: { state: 'free' } });
  const timing = await c.timing('bk_genesis', 'ed_v1-brenton', 0);
  expect(timing).toMatchObject({ v: 2, granularity: 'word' });
});

test('a malformed answer is a readable ContentError, never a crash', async () => {
  const c = createContentClient(fixtureRequest({ '/api/v1/content/works/bk_genesis': { work: { id: 'bk_genesis', title: 'Genesis', editions: [] } },
    '/api/v1/content/works/bk_genesis/editions/ed_v1-brenton/document': { document: { title: 'Genesis', chapters: [] } } }));
  await expect(c.work('bk_genesis')).rejects.toThrow(ContentError);
  await expect(c.document('bk_genesis', 'ed_v1-brenton')).rejects.toThrow('The library sent something this app cannot read (a document without chapters).');
});

test('ids that are not born-with ids are refused before any request', async () => {
  const asked: string[] = [];
  const c = createContentClient(fixtureRequest({}, asked));
  expect(() => c.work('../../api/user')).toThrow(ContentError);
  expect(asked).toEqual([]);
});

test('catalogue preserves section order and refuses groups pointing at missing works', async () => {
  const page = '/api/v1/content/catalogue';
  const works = [{ id: 'bk_1-samuel', title: '1 Samuel' }, { id: 'bk_2-samuel', title: '2 Samuel' }];
  const sections = [{ id: 'historical-books', title: 'Historical Books', groups: [
    { id: 'canon-book-9', title: 'Samuel', workIds: works.map((work) => work.id) },
  ] }];
  const client = createContentClient(fixtureRequest({ [page]: { vertical: 'ethiopiancanon', works, sections } }));
  await expect(client.catalogue()).resolves.toEqual({ vertical: 'ethiopiancanon', works, sections });
  const broken = createContentClient(fixtureRequest({ [page]: { vertical: 'ethiopiancanon', works: works.slice(0, 1), sections } }));
  await expect(broken.catalogue()).rejects.toThrow(ContentError);
});

const dailyDate = '2026-12-09';
const dailyPath = `/api/v1/content/daily?date=${dailyDate}`;
const daily = {
  date: dailyDate, key: 'advent-11', title: 'The one Paul names',
  document: { kind: 'devotional', id: 'advent-11', revisionId: 'devotional-revision' }, audio: null,
};
const paired = {
  ...daily,
  document: { kind: 'daily', id: dailyDate, revisionId: 'daily-revision' },
  devotional: {
    title: daily.title, reader_path: '/read-document/devotional/advent-11',
    revision_id: 'devotional-revision', access: { state: 'free' },
  },
  learning: {
    title: 'Who lives the human life of Christ?', reader_path: '/read-document/learning/advent-11',
    revision_id: 'learning-revision', access: { state: 'preview' },
  },
};

test('daily preserves both server-provided titles and distinct document revisions without changing the daily document', async () => {
  const c = createContentClient(fixtureRequest({ [dailyPath]: { item: paired, offers: {} } }));
  await expect(c.daily(dailyDate)).resolves.toMatchObject({
    document: paired.document,
    devotional: { title: paired.devotional.title, document: daily.document, access: { state: 'free' } },
    learning: {
      title: paired.learning.title, document: { kind: 'learning', id: 'advent-11', revisionId: 'learning-revision' },
      access: { state: 'preview' },
    },
  });
});

test('daily accepts an older devotional-only response without inventing a learning part', async () => {
  const c = createContentClient(fixtureRequest({ [dailyPath]: { item: daily, offers: {} } }));
  const answer = await c.daily(dailyDate);
  expect(answer.document).toMatchObject(daily.document);
  expect(answer.title).toBe(daily.title);
  expect(answer.learning).toBeUndefined();
  expect(answer.devotional).toBeUndefined();
});

test('unknown access stays closed and a part with the wrong destination is omitted', async () => {
  const c = createContentClient(fixtureRequest({ [dailyPath]: { item: {
    ...paired,
    devotional: { ...paired.devotional, access: null },
    learning: { ...paired.learning, reader_path: '/read-document/learning/advent-12' },
  } } }));
  const answer = await c.daily(dailyDate);
  expect(answer.devotional?.access).toEqual({ state: 'locked' });
  expect(answer.learning).toBeUndefined();
});
