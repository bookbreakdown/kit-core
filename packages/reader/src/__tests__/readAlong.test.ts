import type { BookDocument } from '@libraryofages/kit-core';
import { chapterBlockKeys, followAt, matchRate, paragraphKey, resolveCues, type AlignmentCue } from '../readAlong';
import { renderChapterHtml } from '../markdown';

const doc: BookDocument = {
  title: 'T',
  finishChapterIndex: null,
  chapters: [
    { index: 0, title: 'One', markdown: 'It was the best of times.\n\n* * *\n\nIt was the  worst\nof times.', wordCount: 12 },
    { index: 1, title: 'Two', markdown: '> A quoted line.\n\n* * *\n\nThe end, café.', wordCount: 7 },
  ],
};

test('paragraph keys ignore whitespace layout and count code points (the server computes the same)', () => {
  expect(paragraphKey('It was the  worst\nof times.')).toBe(paragraphKey('  It was the worst of times. '));
  // Fixed vectors shared with tests/Unit/ReadAlong/ParagraphKeyTest.php
  expect(paragraphKey('The end, café.')).toBe('14:' + paragraphKey('The end, café.').split(':')[1]);
  expect(paragraphKey('')).toBe('0:811c9dc5');
  expect(paragraphKey('a')).toBe('1:e40c292c');
  expect(paragraphKey('café 😀')).toBe(paragraphKey('café\n😀'));
  expect(paragraphKey('café 😀').startsWith('6:')).toBe(true);
});

/** Top-level elements of an HTML fragment (what `#column > *` sees). */
function topLevelElements(html: string): number {
  let depth = 0, count = 0;
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*?(\/?)>/g)) {
    const [, close, tag, selfClose] = m;
    const voidTag = selfClose === '/' || ['hr', 'br', 'img'].includes(tag);
    if (close) { depth--; continue; }
    if (depth === 0) count++;
    if (!voidTag) depth++;
  }
  return count;
}

test('block keys line up one-for-one with the elements the chapter HTML renders', () => {
  for (const ch of doc.chapters) {
    const html = renderChapterHtml(ch.markdown);
    expect(chapterBlockKeys(ch.markdown)).toHaveLength(topLevelElements(html));
  }
  expect(chapterBlockKeys(doc.chapters[0].markdown)[2]).toBe(paragraphKey('It was the worst of times.'));
});

test('cues resolve across chapters, duplicates go forward, unknown and out-of-order cues are dropped', () => {
  const cues: AlignmentCue[] = [
    [0, 4, paragraphKey('It was the best of times.')],
    [4.5, 5, paragraphKey('* * *')],
    [5.5, 9, paragraphKey('It was the worst of times.')],
    [9.5, 11, paragraphKey('A paragraph the reader does not have.')],
    [8, 9, paragraphKey('> A quoted line.')], // goes back in time: dropped
    [11.5, 13, paragraphKey('> A quoted line.')],
    [13.5, 14, paragraphKey('* * *')],
    [14.5, 16, paragraphKey('The end, café.')],
  ];
  const tokens = resolveCues(doc, cues);
  expect(tokens.map((t) => [t[3], t[4]])).toEqual([[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]]);
  expect(matchRate(cues, tokens)).toBeCloseTo(6 / 8);
});

test('a leading duplicate takes the occurrence just before the next unique paragraph', () => {
  const tokens = resolveCues(doc, [[0, 1, paragraphKey('* * *')], [1, 2, paragraphKey('The end, café.')]]);
  expect(tokens.map((t) => [t[3], t[4]])).toEqual([[1, 1], [1, 2]]);
});

test('follow holds the last paragraph through silent gaps and reports progress inside a paragraph', () => {
  const tokens = resolveCues(doc, [[1, 5, paragraphKey('It was the best of times.')], [6, 10, paragraphKey('It was the worst of times.')]]);
  expect(followAt(tokens, 0.5)).toBeNull();
  expect(followAt(tokens, 3)).toEqual({ chapterIndex: 0, block: 0, frac: 0.5 });
  expect(followAt(tokens, 5.5)).toEqual({ chapterIndex: 0, block: 0, frac: 1 });
  expect(followAt(tokens, 9)).toEqual({ chapterIndex: 0, block: 2, frac: 0.75 });
  expect(followAt(tokens, 99)).toEqual({ chapterIndex: 0, block: 2, frac: 1 });
  expect(followAt([], 3)).toBeNull();
});

test('garbage cues never throw', () => {
  expect(resolveCues(doc, [null as never, [1] as never, [NaN, 2, 'x'], [3, 2, paragraphKey('* * *')], [0, 1, 42 as never]])).toEqual([]);
});
