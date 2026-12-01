import { followAt, matchRate, paragraphKey, parseAlignment, readAlongTokens, resolveCues, tokenAt, type AlignmentCue } from '../read-along';
import * as kit from '../index';

const k = paragraphKey;
// Two chapters of block keys, as a host's renderer would emit them.
const blocks = [
  [k('It was the best of times.'), k('* * *'), k('It was the worst of times.')],
  [k('> A quoted line.'), k('* * *'), k('The end, café.')],
];

test('paragraph keys ignore whitespace layout and count code points (vectors shared with the server)', () => {
  expect(k('It was the  worst\nof times.')).toBe(k('  It was the worst of times. '));
  expect(k('')).toBe('0:811c9dc5');
  expect(k('a')).toBe('1:e40c292c');
  expect(k('café 😀')).toBe(k('café\n😀'));
  expect(k('café 😀').startsWith('6:')).toBe(true);
});

test('cues resolve across chapters, duplicates go forward, unknown and out-of-order cues are dropped', () => {
  const cues: AlignmentCue[] = [
    [0, 4, k('It was the best of times.')],
    [4.5, 5, k('* * *')],
    [5.5, 9, k('It was the worst of times.')],
    [9.5, 11, k('A paragraph the reader does not have.')],
    [8, 9, k('> A quoted line.')],
    [11.5, 13, k('> A quoted line.')],
    [13.5, 14, k('* * *')],
    [14.5, 16, k('The end, café.')],
  ];
  const tokens = resolveCues(blocks, cues);
  expect(tokens.map((t) => [t[3], t[4]])).toEqual([[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]]);
  expect(matchRate(cues, tokens)).toBeCloseTo(6 / 8);
});

test('a leading duplicate takes the occurrence just before the next unique paragraph', () => {
  const tokens = resolveCues(blocks, [[0, 1, k('* * *')], [1, 2, k('The end, café.')]]);
  expect(tokens.map((t) => [t[3], t[4]])).toEqual([[1, 1], [1, 2]]);
});

test('follow holds the last paragraph through silent gaps and reports progress inside it', () => {
  const tokens = resolveCues(blocks, [[1, 5, k('It was the best of times.')], [6, 10, k('It was the worst of times.')]]);
  expect(followAt(tokens, 0.5)).toBeNull();
  expect(followAt(tokens, 3)).toEqual({ chapterIndex: 0, block: 0, frac: 0.5 });
  expect(followAt(tokens, 5.5)).toEqual({ chapterIndex: 0, block: 0, frac: 1 });
  expect(followAt(tokens, 9)).toEqual({ chapterIndex: 0, block: 2, frac: 0.75 });
  expect(followAt(tokens, 99)).toEqual({ chapterIndex: 0, block: 2, frac: 1 });
  expect(followAt([], 3)).toBeNull();
  expect(tokenAt(tokens, 5.5)).toBe(-1);
});

test('garbage never throws: bad cues are dropped, a bad file is no alignment', () => {
  expect(resolveCues(blocks, [null as never, [1] as never, [NaN, 2, 'x'], [3, 2, k('* * *')], [0, 1, 42 as never]])).toEqual([]);
  expect(parseAlignment(null)).toBeNull();
  expect(parseAlignment({ v: 2, cues: [[0, 1, 'x']] })).toBeNull();
  expect(parseAlignment({ v: 1, cues: [['a', 1, 'x']] })).toBeNull();
  expect(parseAlignment({ v: 1, chapter_number: 3, duration: 9, cues: [[0, 1, 'x'], 'junk'] })).toEqual({ chapterNumber: 3, duration: 9, cues: [[0, 1, 'x']] });
});

test('an alignment for another edition (under 60% placed) gives no tokens, so the host shows nothing', () => {
  const fits = parseAlignment({ v: 1, cues: [[0, 1, k('It was the best of times.')], [1, 2, k('It was the worst of times.')]] });
  const other = parseAlignment({ v: 1, cues: [[0, 1, k('It was the best of times.')], [1, 2, k('x')], [2, 3, k('y')]] });
  expect(readAlongTokens(blocks, fits)).toHaveLength(2);
  expect(readAlongTokens(blocks, other)).toEqual([]);
  expect(readAlongTokens(blocks, null)).toEqual([]);
});

test('the package root exports the read-along surface', () => {
  expect(typeof kit.resolveCues).toBe('function');
  expect(kit.READ_ALONG_MIN_MATCH).toBe(0.6);
});
