import { readFileSync } from 'fs';
import { join } from 'path';
import {
  blockAttributes, chapterBlocks, chapterFromBlocks, chapterMarks, findAnchor, markdownAnchors, parseAccess, parseAnnotation,
  placeAnnotations, splitBlocks, stripAnchors, wordCount, type BookDocument,
} from '../index';
import { ecAnnotation, ecLock, type EcNote, type EcOffer } from '../../fixtures/annotations/ec-adapter';

const FIX = join(__dirname, '../../fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> };
const notes = json('annotations/ec-v1-brenton-ch1-annotations.json').data.annotations as EcNote[];
const offer = json('annotations/ec-offer-ec-unlock.json').offer as EcOffer;
const REV = 'ec:v1-brenton';
const genesis: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: REV, chapters: [
  chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]),
] };
const words = (path: string) => stripAnchors(chapterBlocks(genesis.chapters[0])[findAnchor(genesis, path)!.block].markdown).trim().split(/\s+/);

describe('annotations on EC Genesis 1 (chunk 3b.1, kit-core side)', () => {
  test('the 2 real notes are placed at their anchors: 1:1 and 1:27, in reading order', () => {
    expect(notes).toHaveLength(2);
    const { placed, dropped } = placeAnnotations(genesis, notes.map((n) => ecAnnotation(n, REV, null)));
    expect(dropped).toEqual([]);
    expect(placed.map((p) => [p.annotation.id, p.annotation.anchor.path, p.chapterIndex, p.block])).toEqual([['1', '1:1', 0, 1], ['2', '1:27', 0, 27]]);
    expect(chapterMarks({ placed, dropped }, 0)).toEqual([
      { id: '1', path: '1:1', start: 0, end: 2, state: 'free' },
      { id: '2', path: '1:27', start: 4, end: 9, state: 'free' },
    ]);
  });

  test('the word range counts words as read-along does: the range covers exactly the server quote (checked here, never used to place)', () => {
    for (const n of notes) {
      const w = words(`${n.anchor.chapter}:${n.anchor.verse}`);
      expect(w.slice(n.anchor.word_start, n.anchor.word_end + 1).join(' ').replace(/[;,.]$/, '')).toBe(n.anchor.quote.replace(/[;,.]$/, ''));
    }
  });

  test('placement is by anchor only: a changed quote changes nothing; another revision, an unknown anchor or a bad range is dropped with a reason', () => {
    const [a, b] = notes.map((n) => ecAnnotation(n, REV, null));
    const r = placeAnnotations(genesis, [
      { ...a, quote: 'something else entirely' },
      { ...b, id: 'x1', anchor: { editionRevisionId: 'ec:v1-summary', path: '1:27' } },
      { ...b, id: 'x2', anchor: { editionRevisionId: REV, path: '1:99' } },
      { ...b, id: 'x3', words: { start: 5, end: 2 } },
      { ...b, id: 'x4', anchor: { editionRevisionId: REV, path: '"><img onerror=1>' } },
      { ...a },
      'not a note',
    ]);
    expect(r.placed.map((p) => p.annotation.id)).toEqual(['1']);
    expect(r.dropped).toEqual([
      { id: 'x1', reason: 'other-revision' }, { id: 'x2', reason: 'no-anchor' }, { id: 'x3', reason: 'bad-words' },
      { id: 'x4', reason: 'invalid' }, { id: '1', reason: 'duplicate' }, { id: null, reason: 'invalid' },
    ]);
  });

  test('access is the server\'s, read fail-closed: a locked note keeps no body or audio; an unknown state is locked', () => {
    const locked = parseAnnotation(ecAnnotation(ecLock(notes[1]), REV, offer))!;
    expect(locked.access).toEqual({ state: 'locked', offerKey: 'ec-unlock', label: 'Part of the full app' });
    expect([locked.body, locked.audioUrl]).toEqual([null, null]);
    // Even if a locked row arrived with its body, the client does not show it.
    expect(parseAnnotation({ ...ecAnnotation(notes[1], REV, null), access: { state: 'locked' } })!.body).toBeNull();
    expect(parseAccess({ state: 'bogus' }).state).toBe('locked');
    expect(parseAccess(undefined).state).toBe('locked');
    expect(parseAccess({ state: 'preview', freeUntilSeconds: 194, offerKey: 'ec-unlock' })).toEqual({ state: 'preview', freeUntilSeconds: 194, offerKey: 'ec-unlock' });
    const free = parseAnnotation(ecAnnotation(notes[0], REV, null))!;
    expect(free.body).toContain('Genesis opens the Orit');
    expect(free.audioUrl).toMatch(/note-v1-orit_opening\.mp3$/);
  });

  test('an annotation preserves supported source links, including exact article query parameters', () => {
    const note = ecAnnotation(notes[0], REV, null);
    const links = [
      { label: 'Summa Theologiae I, q. 2, a. 3', href: '/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.3' },
      { label: 'Dei Verbum', href: 'https://www.vatican.va/example#3' },
    ];
    const sources = [...links, null, { label: 'Script', href: 'javascript:alert(1)' },
      { label: 'Other origin', href: '//example.test/read/bk_text/ed_text' },
      { label: 'Relative traversal', href: '/read/../ed_text' }, { label: 'Missing host', href: 'https://' }];
    expect(parseAnnotation({ ...note, links: sources })?.links).toEqual(links);
    expect(parseAnnotation({ ...note, links: sources, access: { state: 'preview' } })?.links).toEqual(links);
    expect(parseAnnotation({ ...note, links, access: { state: 'locked' } })?.links).toBeUndefined();
    expect(parseAnnotation(note)?.links).toBeUndefined();
  });
});

describe('block roles and holds (chunk 3b.2, kit-core side)', () => {
  const lesson = chapterFromBlocks(0, 'Lesson 4', [
    { markdown: '### Lesson 4', path: 'L4' },
    { markdown: 'In the beginning God made the heaven and the earth.', path: 'L4.1', role: 'scripture' },
    { markdown: 'Lord, open my lips.', path: 'L4.2', role: 'prayer' },
    { markdown: 'What does it mean to begin?', path: 'L4.3', role: 'reflection' },
    { markdown: 'The beginning is the most important part of the work.', path: 'L4.4', role: 'quote' },
    { markdown: 'Verses 5 to 9 are not in this edition. They survive only in the Ge\'ez text.', hold: { from: '1:5', to: '1:9' } },
    { markdown: 'A plain paragraph.', path: 'L4.5', role: 'sermon' as never },
  ]);

  test('roles and holds are written into the Markdown and recorded on the blocks', () => {
    expect(lesson.blocks!.map((b) => [b.path, b.role ?? null, b.hold ?? null])).toEqual([
      ['L4', null, null], ['L4.1', 'scripture', null], ['L4.2', 'prayer', null], ['L4.3', 'reflection', null], ['L4.4', 'quote', null],
      ['1:5', null, { from: '1:5', to: '1:9' }], ['L4.5', null, null],
    ]);
    expect(lesson.blocks![2].markdown).toBe('{.prayer}{#L4.2}Lord, open my lips.');
    expect(lesson.blocks![5].markdown).toBe("{hold:1:5~1:9}Verses 5 to 9 are not in this edition. They survive only in the Ge'ez text.");
  });

  test('the Markdown alone carries them back (a download or cache keeps roles and holds)', () => {
    expect(splitBlocks(lesson.markdown)).toEqual(lesson.blocks);
    expect(blockAttributes('{v:1:3}And God said')).toEqual({ path: '1:3' });
    expect(blockAttributes('{.prayer}{v:1:3}{.quote}text')).toEqual({ path: '1:3', role: 'prayer' });
  });

  test('a held range is found by "Go to" at both ends; markers are not words', () => {
    const doc: BookDocument = { title: 'L', finishChapterIndex: null, chapters: [lesson] };
    expect(findAnchor(doc, '1:5')).toEqual({ chapterIndex: 0, block: 5 });
    expect(findAnchor(doc, '1:9')).toEqual({ chapterIndex: 0, block: 5 });
    expect(markdownAnchors(lesson.blocks![5].markdown)).toEqual(['1:5', '1:9']);
    expect(stripAnchors(lesson.markdown)).not.toMatch(/\{[.#]|\{hold:|\{v:/);
    expect(lesson.wordCount).toBe(wordCount(stripAnchors(lesson.markdown)));
  });
});
