import {
  ancestorPaths, blockAttributes, chapterBlocks, correspondingAnchor, defaultEdition, documentAnchors, findAnchor, parallelDocument,
  parseWork, splitBlocks, stripAnchors,
} from '../index';
import { ecJson, ecSummaryDocument, ecTextDocument, ecWork } from '../../fixtures/editions/ec-adapter';

// Real EC Genesis (guest GETs 2026-12-01): Brenton and KJV chapters 1-5, and the summarized version (one chapter, 56 paragraphs).
const brenton = ecTextDocument('v1-brenton', [1, 2, 3, 4, 5], 'ec:v1-brenton');
const kjv = ecTextDocument('v1-kjv', [1, 2, 3, 4, 5], 'ec:v1-kjv');
const summary = ecSummaryDocument('ec:900001');

describe('Work.editions[] (chunk 3c.1, kit-core side)', () => {
  test('EC Genesis as a work: five texts, the summary as an edition of the same work, and a parallel edition', () => {
    const { work, dropped } = parseWork(ecWork());
    expect(dropped).toEqual([]);
    expect(work!.id).toBe('bk_ec_v1');
    expect(work!.editions.map((e) => [e.id, e.kind])).toEqual([
      ['ed_ec_v1-brenton', 'text'], ['ed_ec_v1-kjv', 'text'], ['ed_ec_v1-douay-rheims', 'text'], ['ed_ec_v1-asv', 'text'], ['ed_ec_v1-web', 'text'],
      ['ed_ec_v1-summary', 'summary'], ['ed_ec_v1-brenton+kjv', 'parallel'],
    ]);
    expect(work!.editions.find((e) => e.kind === 'summary')!.label).toBe('The summarized version');
    expect(defaultEdition(work!).id).toBe('ed_ec_v1-brenton');
  });

  test('a bad edition is dropped and reported; a parallel must name two editions of the work; the default falls back to a text', () => {
    const { work, dropped } = parseWork({ id: 'bk_x', title: 'X', defaultEditionId: 'ed_gone', editions: [
      { id: 'ed_s', label: 'Summary', kind: 'summary' },
      { id: 'ed_a', label: 'A', kind: 'text' },
      { id: 'ed_a', label: 'A again', kind: 'text' },
      { id: 'ed_b', label: 'B', kind: 'audio' },
      { label: 'No id', kind: 'text' },
      { id: 'ed_c', label: '', kind: 'text' },
      { id: 'ed_p', label: 'A with S', kind: 'parallel', parallelOf: ['ed_a', 'ed_missing'] },
    ] });
    expect(work!.editions.map((e) => e.id)).toEqual(['ed_s', 'ed_a']);
    expect(work!.defaultEditionId).toBe('ed_a');
    expect(dropped).toEqual([
      { id: 'ed_a', reason: 'duplicate-id' }, { id: 'ed_b', reason: 'unknown-kind' }, { id: null, reason: 'no-id' },
      { id: 'ed_c', reason: 'no-label' }, { id: 'ed_p', reason: 'parallel-needs-two-editions' },
    ]);
    expect(parseWork({ id: 'bk_y', title: 'Y', editions: [] }).work).toBeNull();
  });
});

describe('the place carries across editions by anchor (chunk 3c.1)', () => {
  test('the real summary has one section per chapter of Genesis, each at that chapter\'s path', () => {
    const paths = chapterBlocks(summary.chapters[0]).map((b) => b.path);
    expect(paths.filter((p) => p && /^\d+$/.test(p))).toEqual(Array.from({ length: 50 }, (_, i) => String(i + 1)));
    expect(paths.filter((p) => p?.startsWith('intro.')).length).toBe(3);
    expect(paths.filter((p) => p?.startsWith('after.')).length).toBe(3);
    // Section 5 is the real retelling of Genesis 5.
    const s5 = chapterBlocks(summary.chapters[0])[findAnchor(summary, '5')!.block];
    expect(stripAnchors(s5.markdown)).toMatch(/^A family line runs from Adam to Noe\./);
  });

  test('Brenton 5:12 → summary section 5 (the enclosing chapter); back → Brenton chapter 5; KJV keeps the exact verse', () => {
    expect(ancestorPaths('5:12')).toEqual(['5']);
    expect(ancestorPaths('I.2.3.1')).toEqual(['I.2.3', 'I.2', 'I']);
    expect(correspondingAnchor(summary, '5:12')).toEqual({ path: '5', chapterIndex: 0, match: 'enclosing' });
    expect(correspondingAnchor(brenton, '5')).toEqual({ path: '5', chapterIndex: 4, match: 'exact' });
    expect(correspondingAnchor(kjv, '5:12')).toEqual({ path: '5:12', chapterIndex: 4, match: 'exact' });
    // A text without chapter headings: the first verse inside the chapter.
    const noHeadings = { ...kjv, chapters: kjv.chapters.map((c) => ({ ...c, blocks: chapterBlocks(c).slice(1), markdown: chapterBlocks(c).slice(1).map((b) => b.markdown).join('\n\n') })) };
    expect(correspondingAnchor(noHeadings, '5')).toEqual({ path: '5:1', chapterIndex: 4, match: 'within' });
    // The summary's introduction has no counterpart in the text: nothing is guessed.
    expect(correspondingAnchor(brenton, 'intro.2')).toBeNull();
    expect(correspondingAnchor(brenton, null)).toBeNull();
    expect(correspondingAnchor(brenton, 'bad path<')).toBeNull();
  });

  test('documentAnchors lists every path in reading order, verse markers included', () => {
    const all = documentAnchors(brenton);
    expect(all[0]).toEqual({ path: '1', chapterIndex: 0 });
    expect(all.find((a) => a.path === '5:12')).toEqual({ path: '5:12', chapterIndex: 4 });
    expect(all.length).toBe(5 + [1, 2, 3, 4, 5].reduce((n, c) => n + ecJson(`ec-v1-brenton-ch${c}.json`).verses.length, 0));
  });
});

describe('parallel texts (chunk 3c.1)', () => {
  test('Brenton beside the KJV: each verse followed by the KJV verse at the same path, drawn with the parallel role', () => {
    const p = parallelDocument(brenton, kjv);
    expect(p.revisionId).toBe('parallel:ec:v1-brenton+ec:v1-kjv');
    const blocks = chapterBlocks(p.chapters[4]);
    const at = blocks.findIndex((b) => b.path === '5:12');
    expect(stripAnchors(blocks[at].markdown)).toBe('And Cainan lived an hundred and seventy years, and he begot Maleleel.');
    expect(blocks[at + 1]).toEqual({ markdown: '{.parallel}And Cainan lived seventy years, and begat Mahalaleel:', role: 'parallel' });
    // Paths stay the primary's: positions, Go to and read-along work unchanged; the heading is not repeated.
    expect(findAnchor(p, '5:12')).toEqual({ chapterIndex: 4, block: at });
    expect(blocks.filter((b) => b.role === 'parallel').length).toBe(ecJson('ec-v1-kjv-ch5.json').verses.length);
    expect(blocks[1].role).toBeUndefined();
    // The Markdown alone carries the role back (a cached chapter keeps it).
    expect(splitBlocks(p.chapters[4].markdown)[at + 1].role).toBe('parallel');
    expect(blockAttributes('{.parallel}x').role).toBe('parallel');
  });
});
