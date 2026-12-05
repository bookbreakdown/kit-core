import { readFileSync } from 'fs';
import { join } from 'path';
import { followAt, followKey, paragraphKey } from '../read-along';
import { fromEcTimings, fromLoaAlignment, parseBoundWordTiming, parseTiming, resolveTiming, timingAnchors, timingMatchRate, timingTokens, type Timing } from '../timing';
import * as kit from '../index';

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../fixtures/timing', name), 'utf8'));
const SHA = 'f80aede83c289d1114a1a46026b72de7e5b29fa00e1026b8b4df0146840efc62';

describe('adapters', () => {
  test('LOA alignment v1 becomes block timing on its text revision; malformed cues are dropped', () => {
    const t = fromLoaAlignment({ v: 1, text_id: 7, audio_sha256: SHA.toUpperCase(), cues: [[0, 1, 'a'], [1, 'x', 'b'], [2, 1, 'c'], [2, 3, 'd']] });
    expect(t).toEqual({ v: 2, granularity: 'block', revisionId: 'loa:7', audioSha256: SHA, cues: [[0, 1, 'a'], [2, 3, 'd']] });
    expect(fromLoaAlignment({ v: 1, text_id: 7, cues: [[0, 1, 'a']] }, 'ed_X')?.revisionId).toBe('ed_X');
    expect(fromLoaAlignment({ v: 2, cues: [[0, 1, 'a']] })).toBeNull();
    expect(fromLoaAlignment({ v: 1, cues: [[0, 1, 'a']] })).toBeNull(); // no revision, no anchor
    expect(fromLoaAlignment('<html>')).toBeNull();
  });

  test('EC timings become word timing: verse tokens at "c:v", the spoken heading at "c"', () => {
    const t = fromEcTimings({ text_edition_version_id: 2, chapter: 1, tokens: [
      ['Chapter', 0, 0.3, 1, null, null], ['One', 0.3, 0.7, 1, null, null], ['In', 1.2, 1.4, 1, 1, 0], ['bad', 2, 1, 1, 1, 1], ['x', 3, 4, 1, 2, null],
    ] }, 'nope');
    expect(t).toEqual({ v: 2, granularity: 'word', revisionId: 'ec:2', audioSha256: null, tokens: [
      ['Chapter', 0, 0.3, '1', 0], ['One', 0.3, 0.7, '1', 1], ['In', 1.2, 1.4, '1:1', 0],
    ] });
    expect(fromEcTimings({ data: { text_edition_version_id: 2, tokens: [['In', 1, 2, 1, 1, 0]] } })?.tokens).toHaveLength(1);
    expect(fromEcTimings({ tokens: [] })).toBeNull();
  });

  test('parseTiming accepts v2 as published and the two legacy shapes, nothing else', () => {
    const v2: Timing = { v: 2, granularity: 'word', revisionId: 'ec:2', audioSha256: null, tokens: [['In', 1, 2, '1:1', 0]] };
    expect(parseTiming(JSON.parse(JSON.stringify(v2)))).toEqual(v2);
    expect(parseTiming({ v: 2, granularity: 'block', revisionId: 'r', cues: [[0, 1, 'k'], [0, 'x', 'k']] })).toEqual({ v: 2, granularity: 'block', revisionId: 'r', audioSha256: null, cues: [[0, 1, 'k']] });
    expect(parseTiming({ v: 2, granularity: 'word', revisionId: 'r', tokens: [['w', 0, 1, '1:1', -1]] })).toBeNull();
    expect(parseTiming({ v: 2, granularity: 'chapter', revisionId: 'r', cues: [] })).toBeNull();
    expect(parseTiming({ v: 1, text_id: 3, cues: [[0, 1, 'k']] })?.granularity).toBe('block');
    expect(parseTiming({ text_edition_version_id: 2, tokens: [['In', 1, 2, 1, 1, 0]] })?.granularity).toBe('word');
    expect(parseTiming(null)).toBeNull();
    expect(parseTiming([1, 2])).toBeNull();
  });

  test('bound timing rejects other editions, recordings, granularities, and any malformed token', () => {
    const timing = { v: 2, granularity: 'word', revisionId: 'edition', audioSha256: SHA,
      tokens: [['First', 0, 1, 'a', 0], ['Second', 1, 2, 'a', 1]] };
    expect(parseBoundWordTiming(timing, 'edition', SHA)).toEqual(timing);
    expect(parseBoundWordTiming(timing, 'different edition', SHA)).toBeNull();
    expect(parseBoundWordTiming(timing, 'edition', 'f'.repeat(64))).toBeNull();
    expect(parseBoundWordTiming({ v: 1, cues: [[0, 2, 'a']] }, 'edition', SHA)).toBeNull();
    expect(parseBoundWordTiming({ ...timing, granularity: 'block', cues: [[0, 2, 'a']] }, 'edition', SHA)).toBeNull();
    for (const invalid of [['First', -1, 1, 'a', 0], ['First', 0, 1, 'a', 0.5], ['First', 0, 1, '', 0]]) {
      expect(parseBoundWordTiming({ ...timing, tokens: [...timing.tokens, invalid] }, 'edition', SHA)).toBeNull();
    }
  });

  test('the index exports the contract', () => {
    expect(typeof kit.parseTiming).toBe('function');
    expect(typeof kit.parseBoundWordTiming).toBe('function');
    expect(typeof kit.timingTokens).toBe('function');
    expect(typeof kit.followKey).toBe('function');
  });
});

describe('resolving onto the reader blocks', () => {
  const word: Timing = { v: 2, granularity: 'word', revisionId: 'ec:2', audioSha256: null, tokens: [
    ['Chapter', 0, 0.3, '1', 0], ['In', 1, 1.2, '1:1', 0], ['the', 1.2, 1.3, '1:1', 1], ['Lost', 2, 2.5, '9:9', 0], ['And', 3, 3.2, '1:2', 0],
  ] };
  const paths = [['1', '1:1', '1:2']];

  test('word tokens land on their verse block with the word index; unknown paths are dropped', () => {
    const tokens = resolveTiming(word, paths);
    expect(tokens).toEqual([['1', 0, 0.3, 0, 0, 0], ['1:1', 1, 1.2, 0, 1, 0], ['1:1', 1.2, 1.3, 0, 1, 1], ['1:2', 3, 3.2, 0, 2, 0]]);
    expect(timingMatchRate(word, tokens)).toBeCloseTo(4 / 5);
    expect(followAt(tokens, 1.25)).toEqual({ chapterIndex: 0, block: 1, frac: 0.5, word: 1 });
    // The exact end of the word is already silence. Following retains the anchor without marking it.
    expect(followAt(tokens, 1.3)).toEqual({ chapterIndex: 0, block: 1, frac: 1, word: 1, silent: true });
    expect(followAt(tokens, 2.4)).toEqual(expect.objectContaining({ word: 1, silent: true }));
    expect(followKey(followAt(tokens, 2.4))).toBe('0:1:w1:silent');
    expect(followAt(tokens, 3)).toEqual({ chapterIndex: 0, block: 2, frac: 0, word: 0 });
    expect(followAt(tokens, 8)).toEqual(expect.objectContaining({ block: 2, word: 0, silent: true }));
    expect(followKey(followAt(tokens, 1.25))).toBe('0:1:w1');
    expect(followKey(followAt(resolveTiming({ v: 2, granularity: 'block', revisionId: 'r', audioSha256: null, cues: [[0, 8, 'k']] }, [['k']]), 5))).toBe('0:0:5');
    expect(followKey(null)).toBe('');
  });

  test('a timing for another edition resolves to nothing', () => {
    expect(timingTokens(word, [['2:1', '2:2']])).toEqual([]);
    expect(timingTokens(word, paths)).toEqual([]);
    expect(timingTokens(null, paths)).toEqual([]);
  });

  test('block cues keep the paragraph-key rules (duplicates go forward)', () => {
    const k = paragraphKey;
    const block: Timing = { v: 2, granularity: 'block', revisionId: 'loa:1', audioSha256: null, cues: [[0, 1, k('A.')], [1, 2, k('* * *')], [2, 3, k('B.')], [3, 4, k('* * *')]] };
    const blocks = [[k('A.'), k('* * *'), k('B.'), k('* * *')]];
    expect(resolveTiming(block, blocks).map((t) => t[4])).toEqual([0, 1, 2, 3]);
    expect(timingTokens(block, blocks)).toEqual([]);
  });
});

describe('real fixtures (pulled read-only 2026-12-01)', () => {
  test('EC v1-brenton Genesis 1: every word token resolves to a verse block of the chapter and to a word inside it', () => {
    const chapter = fixture('ec-v1-brenton-ch1-chapter.json').data;
    const timing = fromEcTimings(fixture('ec-v1-brenton-ch1-timings.json'))!;
    expect(timing.revisionId).toBe('ec:2');
    expect(timing.tokens).toHaveLength(861);
    // The reader's blocks: the chapter heading, then one block per verse, each carrying its anchor.
    const verses = chapter.verses as Array<{ anchor: string; text: string }>;
    expect(verses).toHaveLength(31);
    const paths = [['1', ...verses.map((v) => v.anchor)]];
    const words = [chapter.chapter_label.split(/\s+/).length, ...verses.map((v) => v.text.trim().split(/\s+/).length)];
    const tokens = timingTokens(timing, paths);
    expect(tokens).toHaveLength(timing.tokens.length);
    for (const t of tokens) {
      expect(t[3]).toBe(0);
      expect(t[5]).toBeLessThan(words[t[4] as number]);
    }
    const anchors = timingAnchors(timing);
    expect(anchors[0]).toEqual({ editionRevisionId: 'ec:2', path: '1' });
    expect(anchors.slice(1).map((a) => a.path)).toEqual(verses.map((v) => v.anchor));
    // The narrated word at a moment: verse 3 is "And God said, Let there be light, …".
    const v3 = tokens.find((t) => t[0] === '1:3')!;
    expect(followAt(tokens, v3[1] + 0.01)).toEqual(expect.objectContaining({ block: 3, word: 0 }));
  });

  test('LOA alignment v1 (The Science of Getting Rich, chapter 2) maps to block timing on its text revision', () => {
    const timing = fromLoaAlignment(fixture('loa-the-science-of-getting-rich-ch2-alignment.json'))!;
    expect(timing).toEqual(expect.objectContaining({ granularity: 'block', revisionId: 'loa:15883', audioSha256: SHA }));
    expect(timing.cues).toHaveLength(16);
    expect(timingAnchors(timing).every((a) => /^\d+:[0-9a-f]{8}$/.test(a.path))).toBe(true);
  });
});
