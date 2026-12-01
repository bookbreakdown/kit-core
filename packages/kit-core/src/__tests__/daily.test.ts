/**
 * Daily content (one-app G3d, chunk 3d.2) on the real Learn Aquinas payload `GET /api/aq/today?date=2026-12-01` (guest):
 * Advent, day 3, "Receiving existence", from ST I q. 2 a. 3, with a 26-second word-timed audio preview.
 */
import { chapterBlocks, dailyDateKey, dailyFor, dailyTrack, isDateKey, parseDailyItem, resolveTiming, timingMatchRate, type DailyItem } from '..';
import { fixture } from '../../fixtures/courses/adapter';
import { aqDailyItem, aqDevotionalDocument, type AqToday } from '../../fixtures/daily/aq-adapter';

const today = fixture('daily/aq-today-2026-12-01.json') as AqToday;
const item = aqDailyItem(today);

describe('a real today?date payload as a DailyItem', () => {
  test('date key, entry key, the server\'s words, the document to open and the source article', () => {
    expect(item).toMatchObject({
      date: '2026-12-01', key: 'advent-03', title: 'Receiving existence', dateLabel: 'Tuesday 1 December 2026', eyebrow: 'Today’s devotional',
      occasion: { key: 'advent', label: 'Advent' },
      document: { kind: 'devotional', id: 'advent-03', path: null, revisionId: 'aq:devotional:advent-03' },
      source: { reference: 'ST I, q. 2, a. 3, respondeo', target: { workId: null, path: 'I.2.3' } },
    });
  });

  test('the audio is the server\'s preview: 26 s free, 3 s fade, the 18.4 s spot, the unlock offer; it plays as a track', () => {
    expect(item.audio).toMatchObject({ durationSeconds: 26, url: expect.stringMatching(/\/api\/aq\/media\/[a-f0-9]{32}$/) });
    expect(item.audio!.access).toEqual({ state: 'preview', freeUntilSeconds: 26, fadeSeconds: 3, offerKey: 'catalogue:aquinas',
      commercial: { id: 'aquinas-unlock-v1', url: expect.stringMatching(/aquinas-unlock-v1\.mp3$/), durationSeconds: 18.4, label: 'Clear Text Editions' } });
    expect(dailyTrack(item)).toMatchObject({ id: 'daily:2026-12-01:advent-03', index: 0, title: 'Receiving existence', durationSeconds: 26, access: { state: 'preview' } });
  });

  test('the devotional opens in the reader with its roles, and every one of its 68 timed words lands on a block', () => {
    const doc = aqDevotionalDocument(today);
    const blocks = chapterBlocks(doc.chapters[0]);
    expect(blocks.map((b) => `${b.path}:${b.role ?? '-'}`)).toEqual([
      'advent-03.0:-', 'advent-03.1:scripture', 'advent-03.2:quote', ...Array.from({ length: 7 }, (_, i) => `advent-03.${i + 3}:reflection`),
    ]);
    expect(doc.chapters[0].markdown.startsWith('## {#advent-03.0}Receiving existence')).toBe(true);
    const timing = item.audio!.timing!;
    expect(timing.granularity).toBe('word');
    expect(timing.granularity === 'word' && timing.tokens.length).toBe(68);
    const tokens = resolveTiming(timing, [blocks.map((b) => b.path ?? '')]);
    expect(timingMatchRate(timing, tokens)).toBe(1);
    // The spoken heading, then "I AM WHO AM." (the scripture block), then the Summa passage.
    expect(tokens.slice(0, 4).map((t) => `${t[0]}#${t[5]}`)).toEqual(['advent-03.0#0', 'advent-03.0#1', 'advent-03.1#0', 'advent-03.1#1']);
    expect(tokens[tokens.length - 1][0]).toBe('advent-03.2');
  });

  test('the item as received survives JSON and the contract parser; a broken item is refused, a broken recording dropped', () => {
    expect(parseDailyItem(JSON.parse(JSON.stringify(item)))).toEqual(item);
    expect(parseDailyItem({ ...item, date: '2026-02-30' })).toBeNull();
    expect(parseDailyItem({ ...item, document: { kind: 'devotional' } })).toBeNull();
    expect(parseDailyItem({ ...item, audio: { url: 'x' } })!.audio).toBeNull();
    expect(parseDailyItem({ ...item, audio: { ...item.audio, access: { state: 'paid' } } })!.audio!.access).toEqual({ state: 'locked' });
    // Review: a recording sent without any access verdict fails closed too, so the player never plays it ungated.
    const noAccess = parseDailyItem({ ...item, audio: { url: 'https://example.test/a.mp3', durationSeconds: 3 } })!;
    expect(noAccess.audio!.access).toEqual({ state: 'locked' });
    expect(dailyTrack(noAccess)!.access).toEqual({ state: 'locked' });
  });
});

describe('which day to ask for', () => {
  test('the reader\'s own calendar day, in their time zone', () => {
    const lateNight = new Date('2026-12-01T04:30:00Z'); // 23:30 on 30 November in New York
    expect(dailyDateKey(lateNight, 'America/New_York')).toBe('2026-11-30');
    expect(dailyDateKey(lateNight, 'UTC')).toBe('2026-12-01');
    expect(dailyDateKey(lateNight, 'Asia/Tokyo')).toBe('2026-12-01');
    expect(isDateKey(dailyDateKey(lateNight, 'Not/AZone'))).toBe(true); // falls back to the device's day
    expect(isDateKey(dailyDateKey(lateNight))).toBe(true);
    expect(() => dailyDateKey(new Date('nonsense'))).toThrow(RangeError);
  });

  test('date keys are real days; a list held by the host answers for a day or not at all', () => {
    expect(['2026-12-01', '2024-02-29'].map(isDateKey)).toEqual([true, true]);
    expect(['2026-02-29', '2026-13-01', '2026-12-1', 20261201].map(isDateKey)).toEqual([false, false, false, false]);
    const items: DailyItem[] = [item, { ...item, date: '2026-12-02', key: 'advent-04' }];
    expect(dailyFor(items, '2026-12-02')!.key).toBe('advent-04');
    expect(dailyFor(items, '2026-12-03')).toBeNull();
  });
});
