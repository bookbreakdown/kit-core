import { createContentClient, localZone } from '../content';
import { parseRoute, routePath, type Route } from '../route';
import { fixtureRequest } from './helpers';

const api = '/api/v1/content';
const today = '2026-12-16';
const day = (date: string) => ({
  date, dateLabel: date, key: date,
  learning: { title: 'Learning', document: { kind: 'learning', id: date }, reader_path: '/read-document/learning/' + date,
    access: { state: 'locked', offerKey: 'catalogue:aquinas' } },
});
test('an archive includes only prior dates, newest first, with distinct gated reader references', async () => {
  const client = createContentClient(fixtureRequest({
    [api + '/daily/archive?through=' + today + '&timezone=' + localZone()]: {
      dates: ['2026-12-13', today, '2026-12-15', '2026-12-17', '2026-12-15'].map(day),
    },
  }));
  const result = await client.formationArchive(today);
  expect(result.dates.map(d => d.date)).toEqual(['2026-12-15', '2026-12-13']);
  expect(result.dates[0].learning).toMatchObject({ document: { id: '2026-12-15' }, access: { state: 'locked' } });
  expect(result.dates[0].devotional).toBeUndefined();
});

test.each<Route>([
  { name: 'tab', tab: 'daily', day: '2027-03-28' },
  { name: 'tab', tab: 'daily', archive: 'learning' },
  { name: 'tab', tab: 'daily', archive: 'devotional' },
  { name: 'read', workId: 'bk_dr1899-luk', editionId: 'ed_douay-rheims-challoner-1899-luk', at: '7:19' },
])('formation deep link survives restoration: %j', route => {
  expect(parseRoute('cte-aquinas:/' + routePath(route), ['home', 'daily'])).toEqual(route);
});

test('each dated reader resource uses the same local timezone', async () => {
  const asked: string[] = [];
  const client = createContentClient(fixtureRequest({}, asked));
  await Promise.allSettled([client.documentRef('learning', today), client.audioRef('learning', today),
    client.annotationsRef('learning', today), client.timingRef('learning', today, 0)]);
  expect(asked).toEqual(['?', '/audio?', '/annotations?', '/timing?track=0&'].map(path =>
    api + '/documents/learning/' + today + path + 'timezone=' + localZone()));
});
