import { QUEUE_RULES, buildQueue, nextQueueItem, parseAccess, stubPlaylist } from '../index';
import { ecAccess, ecChapterPlaylist, ecQueueKeys, ecQueueWorks, fixture, type EcAudio, type EcQueueItem } from '../../fixtures/preview/ec-adapter';

// Real EC listening queues (guest GETs 2026-12-01): 86 summaries, 4 books (one coming soon with a stub).
const q = (mode: string) => fixture(`queue/ec-listening-queue-${mode}.json`).items as EcQueueItem[];
const works = ecQueueWorks(q('summaries'), q('books'));

describe('listening queues as playlist builders (chunk 3c.2, kit-core side)', () => {
  test('the kit rules rebuild every EC listening mode exactly as the server orders it', () => {
    expect(QUEUE_RULES).toEqual(['summary-then-book', 'book-only', 'summary-only']);
    expect(buildQueue('summary-then-book', works).map((i) => i.key)).toEqual(ecQueueKeys(q('summary_then_book')));
    expect(buildQueue('book-only', works).map((i) => i.key)).toEqual(ecQueueKeys(q('books')));
    expect(buildQueue('summary-only', works).map((i) => i.key)).toEqual(ecQueueKeys(q('summaries')));
    expect(buildQueue('summary-then-book', works).length).toBe(90);
    expect(buildQueue('summary-then-book', works).slice(0, 4).map((i) => [i.key, i.status, i.editionId])).toEqual([
      ['bk_ec_v1:summary', 'ready', 'ed_ec_v1-summary'], ['bk_ec_v1:book', 'ready', 'ed_ec_v1-brenton'],
      ['bk_ec_v2:summary', 'ready', 'ed_ec_v2-summary'], ['bk_ec_v2:book', 'coming_soon', null],
    ]);
    expect(() => buildQueue('shuffle' as never, works)).toThrow('Unknown queue rule');
  });

  test('next item: a coming-soon book plays its stub; one with no stub is passed over; the end is null', () => {
    const items = buildQueue('summary-then-book', works);
    expect(nextQueueItem(items, null)!.key).toBe('bk_ec_v1:summary');
    expect(nextQueueItem(items, 'bk_ec_v2:summary')!.key).toBe('bk_ec_v2:book');
    expect(stubPlaylist(nextQueueItem(items, 'bk_ec_v2:summary')!)).toEqual({ id: 'queue-stub:bk_ec_v2:book', title: 'Exodus', finishTrackIndex: null,
      tracks: [{ id: 'queue-stub:bk_ec_v2:book', index: 0, title: 'Exodus', source: { kind: 'url', url: 'https://my.cleartexteditions.com/api/ec/audio/cf6a53ef6ff7e5bd4ece86871beb576e/files/stub-exodus-book.mp3' }, durationSeconds: 6.288, backMatter: false }] });
    const noStub = items.map((i) => (i.key === 'bk_ec_v2:book' ? { ...i, stub: null } : i));
    expect(nextQueueItem(noStub, 'bk_ec_v2:summary')!.key).toBe('bk_ec_v3:summary');
    expect(nextQueueItem(items, items[items.length - 1].key)).toBeNull();
    expect(nextQueueItem(items, 'not-in-queue')).toBeNull();
  });
});

describe('preview access on a recording (chunk 3c.2, kit-core side)', () => {
  test('EC\'s real preview payload maps to the kit access block: 163.627 s free, 3 s fade, the 18.1 s commercial, the ec-unlock offer', () => {
    const a = fixture('preview/ec-v2-summary-ch1-audio.json') as EcAudio;
    const list = ecChapterPlaylist(a, 'Exodus · summarized version');
    expect(list.tracks[0].access).toEqual({ state: 'preview', freeUntilSeconds: 163.627, fadeSeconds: 3, offerKey: 'ec-unlock',
      commercial: { id: 'ec-unlock-v1', url: 'https://my.cleartexteditions.com/api/ec/audio/cf6a53ef6ff7e5bd4ece86871beb576e/files/commercial-v1.mp3', durationSeconds: 18.1, label: 'Clear Text Editions' } });
    expect(ecAccess((fixture('preview/ec-v1-summary-ch1-audio.json') as EcAudio).access)).toEqual({ state: 'free', fadeSeconds: 3 });
  });

  test('the access parser stays fail-closed and drops a malformed commercial', () => {
    expect(parseAccess({ state: 'preview', freeUntilSeconds: 194, fadeSeconds: -1, commercial: { id: 'x', url: '', durationSeconds: 18.1 } })).toEqual({ state: 'preview', freeUntilSeconds: 194 });
    expect(parseAccess({ state: 'weird' })).toEqual({ state: 'locked' });
  });
});
