import { ContentError, createContentClient } from '../content';
import { fixtureRequest } from './helpers';

const learning = '/api/v1/content/documents/learning/advent-11';
const lesson = '/api/v1/content/documents/lesson/foundation.1';
const offer = { key: 'aquinas', title: 'Unlock daily learning', body: 'Read and listen to the full lesson.' };

test('the paired calendar entry opens its own preview, notes, and playback resources', async () => {
  const asked: string[] = [];
  const client = createContentClient(fixtureRequest({
    [learning]: {
      document: { title: 'Daily Learning', revisionId: 'daily-learning-v1', chapters: [{ title: 'Preview', markdown: 'An introduction.' }] },
      access: { state: 'preview', offerKey: 'aquinas' }, offers: { aquinas: offer },
    },
    [`${learning}/annotations`]: { revisionId: 'daily-learning-v1', annotations: [], offers: {} },
    [`${learning}/audio`]: { playlist: { id: 'aq:learning:advent-11', title: 'Daily Learning', tracks: [] }, offers: { aquinas: offer } },
    [`${learning}/timing?track=0`]: { timing: null },
  }, asked));
  await expect(client.documentRef('learning', 'advent-11')).resolves.toMatchObject({
    document: { revisionId: 'daily-learning-v1', chapters: [{ index: 0, markdown: 'An introduction.' }] },
    access: { state: 'preview', offerKey: 'aquinas' }, offers: { aquinas: offer },
  });
  await expect(client.annotationsRef('learning', 'advent-11')).resolves.toMatchObject({ revisionId: 'daily-learning-v1' });
  await expect(client.audioRef('learning', 'advent-11')).resolves.toMatchObject({ playlist: { id: 'aq:learning:advent-11', tracks: [] } });
  await expect(client.timingRef('learning', 'advent-11', 0)).resolves.toBeNull();
  expect(asked).toEqual([learning, `${learning}/annotations`, `${learning}/audio`, `${learning}/timing?track=0`]);
});

test('the server can return a locked, empty lesson with its offer', async () => {
  const client = createContentClient(fixtureRequest({
    [lesson]: { document: { title: 'Locked lesson', chapters: [] }, access: { state: 'locked', offerKey: 'ec' }, offers: {} },
  }));
  await expect(client.documentRef('lesson', 'foundation.1')).resolves.toMatchObject({
    document: { title: 'Locked lesson', chapters: [] }, access: { state: 'locked', offerKey: 'ec' },
  });
});

test('an invalid document ID never sends a request', () => {
  const asked: string[] = [];
  const client = createContentClient(fixtureRequest({}, asked));
  expect(() => client.documentRef('lesson', 'foundation/1')).toThrow(ContentError);
  expect(asked).toEqual([]);
});
