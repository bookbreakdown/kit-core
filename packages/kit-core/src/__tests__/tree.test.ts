import {
  ContentTreeError, findNode, firstPlayable, indexTree, isGreyed, isSkipped, nextPlayable, parseContentTree, parseTreeNodeAnswer,
  pathTo, previousPlayable, timeLeft, withLoadedNode,
} from '../tree';
import type { ContentTreeAnswer, SequenceStep, SwitchState, TreeSwitch } from '../tree';

// ---------------------------------------------------------------------------------------------------------------------
// Fixtures: hand-built trees with the real shape (docs/contracts.md "Content tree"). Built as raw JSON and run through
// parseContentTree, as the app would.

type Raw = Record<string, unknown>;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const chapter = (ed: string, book: string, n: number, extra: Raw = {}): Raw => ({
  id: `${ed}#${n}`, kind: 'chapter', title: String(n), displayTitle: `${book} ${n}`,
  target: { workId: ed.replace('ed_', 'wk_'), editionId: ed, chapterIndex: n - 1 },
  playable: true, durationSeconds: 600, wordCount: 1500, ...extra,
});
const summary = (ed: string, book: string, extra: Raw = {}): Raw => ({
  id: `${ed}-summary`, kind: 'summary', title: 'Summary', displayTitle: `${book} · Summary`,
  playable: true, durationSeconds: 300, wordCount: 700, ...extra, flags: { summary: true, ...(extra.flags as Raw | undefined) },
});
const book = (n: number, title: string, children: Raw[], extra: Raw = {}): Raw => ({
  id: `canon-book-${n}`, kind: 'book', title, displayTitle: title, children, ...extra,
});
const shared = { flags: { shared66: true } };

const bibleRaw: Raw = {
  vertical: 'ethiopiancanon',
  revision: 'r1',
  artworkFallbackUrl: 'https://example.test/hero.jpg',
  root: {
    id: 'root', kind: 'group', title: 'Ethiopian Bible', displayTitle: 'Ethiopian Bible',
    children: [
      {
        id: 'band-ot', kind: 'group', title: 'Old Testament', displayTitle: 'Old Testament', counts: { books: 46 },
        children: [
          {
            id: 'div-law', kind: 'group', title: 'Law', displayTitle: 'Law',
            children: [
              // Genesis: shared66 set on the book only; the leaves inherit it.
              book(1, 'Genesis', [summary('ed_gen', 'Genesis'), ...range(1, 50).map((n) => chapter('ed_gen', 'Genesis', n))], shared),
              book(2, 'Exodus', [summary('ed_exo', 'Exodus'), ...range(1, 40).map((n) => chapter('ed_exo', 'Exodus', n))], shared),
            ],
          },
          {
            id: 'div-history', kind: 'group', title: 'History', displayTitle: 'History',
            children: [
              // 2 Chronicles holds an extract: the book is not shared66; its summary and chapters 1–36 are.
              book(14, '2 Chronicles', [
                {
                  id: 'grp-2chr-extracts', kind: 'group', title: 'Prayer of Manasseh', displayTitle: '2 Chronicles · Prayer of Manasseh',
                  children: [{ id: 'ref-manasseh', kind: 'chapter', title: 'Prayer of Manasseh', displayTitle: 'Prayer of Manasseh', refId: 'ed_2chr#37' }],
                },
                summary('ed_2chr', '2 Chronicles', shared),
                ...range(1, 36).map((n) => chapter('ed_2chr', '2 Chronicles', n, shared)),
                chapter('ed_2chr', '2 Chronicles', 37, { title: 'Prayer of Manasseh', displayTitle: 'Prayer of Manasseh', playable: false, durationSeconds: null, wordCount: 400 }),
              ], { extendedTag: 'Prayer of Manasseh' }),
              book(15, 'Kufale', [summary('ed_kuf', 'Kufale'), ...range(1, 50).map((n) => chapter('ed_kuf', 'Kufale', n))], { flags: { onlyInEthiopia: true } }),
              book(20, 'Esther', [
                {
                  id: 'grp-esther-additions', kind: 'group', title: 'Additions to Esther', displayTitle: 'Additions to Esther',
                  children: ['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({
                    id: `ed_est#add-${l}`, kind: 'extract', title: l, displayTitle: `Additions to Esther · ${l}`, flags: { extendedOnly: true },
                    playable: true, durationSeconds: 120, wordCount: 300, clip: { startSeconds: 10, endSeconds: 130 },
                  })),
                },
                summary('ed_est', 'Esther', shared),
                ...range(1, 10).map((n) => chapter('ed_est', 'Esther', n, shared)),
              ], { extendedTag: 'Additions A–F' }),
              book(21, '1 Meqabyan', [summary('ed_1meq', '1 Meqabyan'), ...range(1, 36).map((n) => chapter('ed_1meq', '1 Meqabyan', n))], { flags: { onlyInEthiopia: true } }),
            ],
          },
          {
            id: 'div-prophets', kind: 'group', title: 'Prophets', displayTitle: 'Prophets',
            children: [
              book(42, 'Daniel', [
                {
                  id: 'grp-daniel-additions', kind: 'group', title: 'Additions to Daniel', displayTitle: 'Additions to Daniel',
                  children: [
                    {
                      id: 'ed_dan#3:24-90', kind: 'extract', title: 'Prayer of Azariah and Song of the Three', displayTitle: 'Additions to Daniel · Song of the Three',
                      flags: { extendedOnly: true }, playable: true, durationSeconds: 400, wordCount: 1000,
                      target: { workId: 'wk_dan', editionId: 'ed_dan', chapterIndex: 2, path: '3:24', endPath: '3:90' },
                    },
                    { id: 'ref-susanna', kind: 'chapter', title: 'Susanna', displayTitle: 'Susanna', refId: 'ed_dan#13' },
                    { id: 'ref-bel', kind: 'chapter', title: 'Bel and the Dragon', displayTitle: 'Bel and the Dragon', refId: 'ed_dan#14' },
                  ],
                },
                summary('ed_dan', 'Daniel', shared),
                ...range(1, 12).map((n) => chapter('ed_dan', 'Daniel', n, shared)),
                chapter('ed_dan', 'Daniel', 13, { title: 'Susanna', displayTitle: 'Susanna' }),
                chapter('ed_dan', 'Daniel', 14, { title: 'Bel and the Dragon', displayTitle: 'Bel and the Dragon' }),
              ], { extendedTag: 'Additions' }),
              book(43, 'Hosea', [summary('ed_hos', 'Hosea'), ...range(1, 14).map((n) => chapter('ed_hos', 'Hosea', n))], shared),
              book(44, 'Joel', [summary('ed_joel', 'Joel'), ...range(1, 3).map((n) => chapter('ed_joel', 'Joel', n))], shared),
              book(46, 'Josippon', [summary('ed_jos', 'Josippon'), ...range(1, 8).map((n) => chapter('ed_jos', 'Josippon', n))], { flags: { onlyInEthiopia: true } }),
            ],
          },
        ],
      },
    ],
  },
};

const article = (q: string, n: number, extra: Raw = {}): Raw => ({
  id: `${q}.${n}`, kind: 'article', title: `Article ${n}`, displayTitle: `${q}.${n}`,
  target: { workId: 'wk_summa', editionId: 'ed_summa', unit: q, path: `${q}.${n}` },
  playable: true, durationSeconds: 240, wordCount: 600, ...extra,
});
const question = (q: string, articles: number, extra: Raw = {}): Raw => ({
  id: q, kind: 'question', title: `Question ${q.split('.')[1]}`, displayTitle: `Question ${q}`,
  children: range(1, articles).map((n) => article(q, n)), ...extra,
});

const aquinasRaw: Raw = {
  vertical: 'aquinas',
  revision: 'a1',
  artworkFallbackUrl: null,
  root: {
    id: 'root', kind: 'group', title: 'Summa Theologiae', displayTitle: 'Summa Theologiae',
    children: [
      {
        id: 'I', kind: 'part', title: 'First Part', displayTitle: 'First Part',
        children: [
          { id: 'I.t1', kind: 'treatise', title: 'Sacred Doctrine', displayTitle: 'Sacred Doctrine', children: [question('I.1', 10)] },
          {
            id: 'I.t2', kind: 'treatise', title: 'The One God', displayTitle: 'The One God',
            children: [
              question('I.2', 3),
              question('I.3', 8),
              { id: 'I.4', kind: 'question', title: 'Question 4', displayTitle: 'Question I.4', childCount: 3 },
              question('I.5', 2),
            ],
          },
        ],
      },
    ],
  },
};

const bible = parseContentTree(bibleRaw);
const aquinas = parseContentTree(aquinasRaw);

const SWITCHES: TreeSwitch[] = [
  { id: 'summaries', skipsFlag: 'summary' },
  { id: 'extended', skipsFlag: 'shared66', includesFlag: 'extendedOnly' },
];
const OFF: SwitchState = {};
const SKIP: SwitchState = { summaries: true };
const EXT: SwitchState = { extended: true };
const BOTH: SwitchState = { summaries: true, extended: true };

const id = (s: SequenceStep | null): string | null => (s && 'node' in s ? s.node.id : s ? `pending:${s.pending.id}` : null);
const next = (tree: ContentTreeAnswer, from: string, st: SwitchState, audioOnly = false, sw = SWITCHES) => id(nextPlayable(tree, from, sw, st, { audioOnly }));
const prev = (tree: ContentTreeAnswer, from: string, st: SwitchState, audioOnly = false, sw = SWITCHES) => id(previousPlayable(tree, from, sw, st, { audioOnly }));

/** Walks forward from the start of the tree, collecting ids until the end or a pending container. */
function walk(tree: ContentTreeAnswer, st: SwitchState, audioOnly = false, sw = SWITCHES): string[] {
  const out: string[] = [];
  let cur = id(firstPlayable(tree, 'root', sw, st, { audioOnly }));
  while (cur && !cur.startsWith('pending:')) {
    out.push(cur);
    cur = next(tree, cur, st, audioOnly, sw);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------

describe('content tree sequence (named cases)', () => {
  it('1. Genesis Summary → Genesis 1 (summaries on)', () => {
    expect(firstPlayable(bible, 'canon-book-1', SWITCHES, OFF)).toEqual({ node: findNode(bible, 'ed_gen-summary') });
    expect(next(bible, 'ed_gen-summary', OFF)).toBe('ed_gen#1');
  });

  it('2. Genesis 50 → Exodus Summary', () => {
    expect(next(bible, 'ed_gen#50', OFF)).toBe('ed_exo-summary');
  });

  it('3. skip summaries on: Genesis 50 → Exodus 1', () => {
    expect(next(bible, 'ed_gen#50', SKIP)).toBe('ed_exo#1');
    expect(firstPlayable(bible, 'canon-book-2', SWITCHES, SKIP)).toEqual({ node: findNode(bible, 'ed_exo#1') });
  });

  it('4. tapping a greyed summary then continuing → chapter 1, switch unchanged', () => {
    const state: SwitchState = { summaries: true };
    expect(isGreyed(bible, 'ed_exo-summary', SWITCHES, state)).toBe(true);
    // The tap opens the summary itself; continuing from it goes to chapter 1 under the same switches.
    expect(firstPlayable(bible, 'ed_exo-summary', SWITCHES, state)).toEqual({ node: findNode(bible, 'ed_exo-summary') });
    expect(next(bible, 'ed_exo-summary', state)).toBe('ed_exo#1');
    expect(next(bible, 'ed_exo-summary', state, true)).toBe('ed_exo#1');
    expect(state).toEqual({ summaries: true });
    // And the next book's summary is still skipped.
    expect(next(bible, 'ed_exo#40', state)).not.toBe('ed_2chr-summary');
  });

  it('5. extended on: 2 Chronicles 36 is skipped and the Prayer of Manasseh plays, then Kufale', () => {
    expect(isSkipped(bible, 'ed_2chr#36', SWITCHES, EXT)).toBe(true);
    expect(isSkipped(bible, 'ed_2chr#37', SWITCHES, EXT)).toBe(false);
    const first = firstPlayable(bible, 'canon-book-14', SWITCHES, EXT);
    expect(id(first)).toBe('ed_2chr#37');
    expect(next(bible, 'ed_2chr#37', EXT)).toBe('ed_kuf-summary');
    // Tapped 2 Chronicles 36 (greyed): continuing goes to the Prayer of Manasseh.
    expect(next(bible, 'ed_2chr#36', EXT)).toBe('ed_2chr#37');
    // From the end of Exodus the extended listen enters 2 Chronicles at the Prayer.
    expect(next(bible, 'ed_exo#40', EXT)).toBe('ed_2chr#37');
  });

  it('6. extended on: Esther additions A→F in order then 1 Meqabyan', () => {
    const seq = ['A', 'B', 'C', 'D', 'E', 'F'].map((l) => `ed_est#add-${l}`);
    expect(next(bible, 'ed_kuf#50', EXT)).toBe(seq[0]);
    for (let i = 0; i < seq.length - 1; i++) expect(next(bible, seq[i], EXT)).toBe(seq[i + 1]);
    expect(next(bible, 'ed_est#add-F', EXT)).toBe('ed_1meq-summary');
  });

  it('7. extended on: Daniel 3:24–90 → Susanna → Bel → Josippon', () => {
    expect(next(bible, 'ed_1meq#36', EXT)).toBe('ed_dan#3:24-90');
    expect(next(bible, 'ed_dan#3:24-90', EXT)).toBe('ed_dan#13');
    expect(next(bible, 'ed_dan#13', EXT)).toBe('ed_dan#14');
    expect(next(bible, 'ed_dan#14', EXT)).toBe('ed_jos-summary');
  });

  it('8. both switches on together', () => {
    expect(walk(bible, BOTH)).toEqual([
      'ed_2chr#37',
      ...range(1, 50).map((n) => `ed_kuf#${n}`),
      ...['A', 'B', 'C', 'D', 'E', 'F'].map((l) => `ed_est#add-${l}`),
      ...range(1, 36).map((n) => `ed_1meq#${n}`),
      'ed_dan#3:24-90', 'ed_dan#13', 'ed_dan#14',
      ...range(1, 8).map((n) => `ed_jos#${n}`),
    ]);
  });

  it('9. Previous mirrors Next', () => {
    for (const st of [OFF, SKIP, EXT, BOTH]) {
      for (const audioOnly of [false, true]) {
        const seq = walk(bible, st, audioOnly);
        expect(seq.length).toBeGreaterThan(10);
        expect(prev(bible, seq[0], st, audioOnly)).toBeNull();
        for (let i = 0; i < seq.length - 1; i++) {
          expect(next(bible, seq[i], st, audioOnly)).toBe(seq[i + 1]);
          expect(prev(bible, seq[i + 1], st, audioOnly)).toBe(seq[i]);
        }
      }
    }
    const summa = walk(aquinas, OFF, false, []);
    for (let i = 0; i < summa.length - 1; i++) expect(prev(aquinas, summa[i + 1], OFF, false, [])).toBe(summa[i]);
  });

  it('10. Aquinas I.2.3 → I.3.1', () => {
    expect(next(aquinas, 'I.2.3', OFF, false, [])).toBe('I.3.1');
    expect(prev(aquinas, 'I.3.1', OFF, false, [])).toBe('I.2.3');
  });

  it('11. Aquinas last article of a treatise → next treatise\'s first article', () => {
    expect(next(aquinas, 'I.1.10', OFF, false, [])).toBe('I.2.1');
    expect(prev(aquinas, 'I.2.1', OFF, false, [])).toBe('I.1.10');
    // Into an unloaded question: pending, then the host loads it and asks again.
    const step = nextPlayable(aquinas, 'I.3.8', [], OFF);
    expect(step).toEqual({ pending: findNode(aquinas, 'I.4') });
    expect(previousPlayable(aquinas, 'I.5.1', [], OFF)).toEqual({ pending: findNode(aquinas, 'I.4') });
    const loaded = parseTreeNodeAnswer({ node: question('I.4', 3) });
    const after = withLoadedNode(aquinas, loaded);
    expect(after).not.toBe(aquinas);
    expect(findNode(aquinas, 'I.4')?.children).toBeUndefined();
    expect(next(after, 'I.3.8', OFF, false, [])).toBe('I.4.1');
    expect(next(after, 'I.4.3', OFF, false, [])).toBe('I.5.1');
    expect(prev(after, 'I.5.1', OFF, false, [])).toBe('I.4.3');
  });

  it('12. end of the tree returns none', () => {
    expect(nextPlayable(bible, 'ed_jos#8', SWITCHES, OFF)).toBeNull();
    expect(nextPlayable(bible, 'ed_jos#8', SWITCHES, BOTH)).toBeNull();
    expect(previousPlayable(bible, 'ed_gen-summary', SWITCHES, OFF)).toBeNull();
    expect(nextPlayable(aquinas, 'I.5.2', [], OFF)).toBeNull();
    expect(nextPlayable(bible, 'no-such-node', SWITCHES, OFF)).toBeNull();
  });
});

describe('content tree rules', () => {
  it('extendedOnly leaves are skipped with extended off', () => {
    expect(isSkipped(bible, 'ed_est#add-A', SWITCHES, OFF)).toBe(true);
    expect(isSkipped(bible, 'ed_dan#3:24-90', SWITCHES, SKIP)).toBe(true);
    expect(next(bible, 'ed_1meq#36', OFF)).toBe('ed_dan-summary');
    expect(next(bible, 'ed_kuf#50', OFF)).toBe('ed_est-summary');
    // With no switch that includes extendedOnly (Aquinas-style config), they are never in sequence.
    expect(isSkipped(bible, 'ed_est#add-A', [], OFF)).toBe(true);
    // A tapped extract continues into the book under the switches.
    expect(next(bible, 'ed_est#add-F', OFF)).toBe('ed_est-summary');
    // Extended off: Daniel plays 1–14 straight through, Susanna and Bel as chapters.
    expect(next(bible, 'ed_dan#12', OFF)).toBe('ed_dan#13');
  });

  it('refId nodes are never returned', () => {
    const ids = new Set<string>();
    for (const st of [OFF, SKIP, EXT, BOTH]) for (const a of [false, true]) walk(bible, st, a).forEach((x) => ids.add(x));
    expect([...ids].some((x) => x.startsWith('ref-'))).toBe(false);
    expect(isSkipped(bible, 'ref-susanna', SWITCHES, EXT)).toBe(true);
    // A shortcut as the starting point behaves as its target.
    expect(next(bible, 'ref-susanna', EXT)).toBe('ed_dan#14');
    expect(firstPlayable(bible, 'ref-manasseh', SWITCHES, OFF)).toEqual({ node: findNode(bible, 'ed_2chr#37') });
    expect(indexTree(bible).order.some((n) => n.refId)).toBe(false);
  });

  it('audioOnly skips playable:false leaves (reader buttons still visit them)', () => {
    expect(next(bible, 'ed_2chr#36', OFF)).toBe('ed_2chr#37');
    expect(next(bible, 'ed_2chr#36', OFF, true)).toBe('ed_kuf-summary');
    expect(prev(bible, 'ed_kuf-summary', OFF, true)).toBe('ed_2chr#36');
    expect(next(bible, 'ed_exo#40', EXT, true)).toBe('ed_kuf-summary');
    expect(walk(bible, OFF, true)).not.toContain('ed_2chr#37');
  });

  it('isGreyed for containers', () => {
    expect(isGreyed(bible, 'canon-book-1', SWITCHES, EXT)).toBe(true);
    expect(isGreyed(bible, 'canon-book-1', SWITCHES, OFF)).toBe(false);
    expect(isGreyed(bible, 'canon-book-14', SWITCHES, EXT)).toBe(false);
    expect(isGreyed(bible, 'canon-book-20', SWITCHES, EXT)).toBe(false);
    expect(isGreyed(bible, 'grp-esther-additions', SWITCHES, OFF)).toBe(true);
    expect(isGreyed(bible, 'grp-esther-additions', SWITCHES, EXT)).toBe(false);
    expect(isGreyed(bible, 'div-law', SWITCHES, EXT)).toBe(true);
    expect(isGreyed(bible, 'div-prophets', SWITCHES, EXT)).toBe(false);
    expect(isGreyed(bible, 'ref-bel', SWITCHES, EXT)).toBe(false);
    expect(isGreyed(bible, 'ref-bel', SWITCHES, OFF)).toBe(false);
    // Unloaded container: its own flags only.
    expect(isGreyed(aquinas, 'I.4', [], OFF)).toBe(false);
    const flagged = parseContentTree({ ...aquinasRaw, root: { ...(aquinasRaw.root as Raw), children: [{ id: 'X', kind: 'question', title: 'X', flags: { summary: true }, childCount: 2 }] } });
    expect(isGreyed(flagged, 'X', SWITCHES, SKIP)).toBe(true);
    expect(isGreyed(flagged, 'X', SWITCHES, OFF)).toBe(false);
    // Tapping a greyed book still opens its first item.
    expect(firstPlayable(bible, 'canon-book-1', SWITCHES, EXT)).toEqual({ node: findNode(bible, 'ed_gen-summary') });
  });

  it('pathTo lists ancestors root → node', () => {
    expect(pathTo(bible, 'ed_gen#6').map((n) => n.id)).toEqual(['root', 'band-ot', 'div-law', 'canon-book-1', 'ed_gen#6']);
    expect(pathTo(aquinas, 'I.2.3').map((n) => n.id)).toEqual(['root', 'I', 'I.t2', 'I.2', 'I.2.3']);
    expect(pathTo(bible, 'nope')).toEqual([]);
  });

  it('indexTree is cached per tree object', () => {
    expect(indexTree(bible)).toBe(indexTree(bible));
    expect(indexTree(bible).leaves.length).toBe(51 + 41 + 38 + 51 + 6 + 11 + 37 + 1 + 15 + 15 + 4 + 9);
  });
});

describe('timeLeft', () => {
  const WPM = { wordsPerMinute: 150 };

  it('audio basis: the rest of the chapter plus the later chapters of the same book', () => {
    // Joel: summary 300 s + 3 chapters × 600 s. At Joel 2, 100 s in: 500 + 600.
    expect(timeLeft(bible, { nodeId: 'ed_joel#2', seconds: 100 }, SWITCHES, OFF, WPM)).toEqual({ seconds: 1100, basis: 'audio' });
    expect(timeLeft(bible, { nodeId: 'ed_joel-summary' }, SWITCHES, OFF, WPM)).toEqual({ seconds: 300 + 1800, basis: 'audio' });
  });

  it('same book only: the last chapter of a book does not count the next book', () => {
    expect(timeLeft(bible, { nodeId: 'ed_joel#3', seconds: 600 }, SWITCHES, OFF, WPM)).toEqual({ seconds: 0, basis: 'audio' });
    expect(timeLeft(bible, { nodeId: 'ed_gen#50', seconds: 0 }, SWITCHES, OFF, WPM)).toEqual({ seconds: 600, basis: 'audio' });
  });

  it('switches respected', () => {
    // Daniel 12 with extended on: chapters are skipped, 13 and 14 counted (current item still counted).
    expect(timeLeft(bible, { nodeId: 'ed_dan#12' }, SWITCHES, EXT, WPM)).toEqual({ seconds: 600 * 3, basis: 'audio' });
    // From the Daniel extract with extended on: the extract + 13 + 14 (refIds not counted).
    expect(timeLeft(bible, { nodeId: 'ed_dan#3:24-90', seconds: 0 }, SWITCHES, EXT, WPM)).toEqual({ seconds: 400 + 1200, basis: 'audio' });
    // Esther 10 with extended off: only itself; the additions before it never count.
    expect(timeLeft(bible, { nodeId: 'ed_est#10' }, SWITCHES, OFF, WPM)).toEqual({ seconds: 600, basis: 'audio' });
  });

  it('reading basis when an item is not narrated', () => {
    // 2 Chronicles 36 → 37 (Prayer, not narrated, 400 words at 150 wpm = 160 s).
    expect(timeLeft(bible, { nodeId: 'ed_2chr#36', seconds: 0 }, SWITCHES, OFF, WPM)).toEqual({ seconds: 600 + 160, basis: 'reading' });
    expect(timeLeft(bible, { nodeId: 'ed_2chr#37' }, SWITCHES, OFF, { wordsPerMinute: 200 })).toEqual({ seconds: 120, basis: 'reading' });
  });

  it('Aquinas scope is the Part; unloaded questions count by their own totals', () => {
    const t = timeLeft(aquinas, { nodeId: 'I.5.1', seconds: 40 }, [], OFF, WPM);
    expect(t).toEqual({ seconds: 200 + 240, basis: 'audio' });
    expect(() => timeLeft(aquinas, { nodeId: 'I.5.1' }, [], OFF, { wordsPerMinute: 0 })).toThrow(RangeError);
    expect(timeLeft(aquinas, { nodeId: 'missing' }, [], OFF, WPM)).toEqual({ seconds: 0, basis: 'reading' });
  });
});

describe('parseContentTree', () => {
  it('rejects bad input with a readable error', () => {
    expect(() => parseContentTree(null)).toThrow(ContentTreeError);
    expect(() => parseContentTree([])).toThrow('not an object');
    expect(() => parseContentTree({ root: {} })).toThrow('no vertical');
    expect(() => parseContentTree({ vertical: 'x' })).toThrow('no root');
    expect(() => parseContentTree({ vertical: 'x', root: { kind: 'group', title: 'r' } })).toThrow('has no id');
    expect(() => parseContentTree({ vertical: 'x', root: { id: 'r', kind: 'shelf', title: 'r' } })).toThrow('unknown kind "shelf"');
    expect(() => parseContentTree({ vertical: 'x', root: { id: 'r', kind: 'group' } })).toThrow('has no title');
    expect(() => parseContentTree({ vertical: 'x', root: { id: 'r', kind: 'group', title: 'r', children: 'no' } })).toThrow('not a list');
    expect(() => parseContentTree({ vertical: 'x', root: { id: 'r', kind: 'chapter', title: 'r' } })).toThrow('must be a container');
    expect(() => parseContentTree({
      vertical: 'x', root: { id: 'r', kind: 'group', title: 'r', children: [{ id: 'a', kind: 'chapter', title: '1' }, { id: 'a', kind: 'chapter', title: '2' }] },
    })).toThrow('"a" appears twice');
    expect(() => parseContentTree({
      vertical: 'x', root: { id: 'r', kind: 'group', title: 'r', children: [{ id: 'a', kind: 'chapter', title: '1', children: [{ id: 'b', kind: 'chapter', title: 'x' }] }] },
    })).toThrow('leaf');
    expect(() => parseContentTree({ vertical: 'x', root: { id: 'r', kind: 'group', title: 'r', children: [null] } })).toThrow('root.children[0] is not an object');
    expect(() => parseTreeNodeAnswer({})).toThrow(ContentTreeError);
  });

  it('drops unknown fields and tolerates absent optional ones', () => {
    const t = parseContentTree({
      vertical: 'x', extra: 1,
      root: {
        id: 'r', kind: 'group', title: 'Root', secret: 'drop me',
        children: [
          { id: 'c', kind: 'chapter', title: '1', flags: { summary: true, shared66: false, custom: true }, durationSeconds: 'NaN', wordCount: -4, playable: 'yes', target: { workId: 'w', bogus: 1, path: '1:1' } },
          { id: 'q', kind: 'question', title: 'Q' },
        ],
      },
    });
    expect(t.revision).toBe('');
    expect(t.artworkFallbackUrl).toBeNull();
    expect(t).not.toHaveProperty('extra');
    expect(t.root).not.toHaveProperty('secret');
    expect(t.root.displayTitle).toBe('Root');
    const c = t.root.children![0];
    expect(c.flags).toEqual({ summary: true, custom: true });
    expect(c).not.toHaveProperty('durationSeconds');
    expect(c.wordCount).toBeNull();
    expect(c).not.toHaveProperty('playable');
    expect(c.target).toEqual({ workId: 'w', editionId: null, path: '1:1' });
    // A question with neither children nor childCount is treated as not loaded.
    expect(nextPlayable(t, 'c', [], {})).toEqual({ pending: t.root.children![1] });
  });

  it('keeps the real fixtures intact', () => {
    expect(bible.vertical).toBe('ethiopiancanon');
    expect(findNode(bible, 'ed_est#add-C')?.clip).toEqual({ startSeconds: 10, endSeconds: 130 });
    expect(findNode(bible, 'canon-book-14')?.extendedTag).toBe('Prayer of Manasseh');
    expect(findNode(aquinas, 'I.4')?.childCount).toBe(3);
  });
});
