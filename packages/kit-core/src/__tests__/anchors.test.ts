import { readFileSync } from 'fs';
import { join } from 'path';
import {
  bookToc, chapterBlocks, chapterFromBlocks, chapterVerses, documentHasAnchors, findAnchor, flattenToc, fromEcTimings, leadingPath,
  parseBook, splitBlocks, stripAnchors, timingTokens, verseMarker, verseMarks, wordCount,
  type BookDocument, type TocNode,
} from '../index';

const FIX = join(__dirname, '../../fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));

// Real payloads, pulled read-only: EC Genesis 1 (Brenton, 31 verses; G2) and Summa I q.2 a.3 (live Aquinas API, G3a).
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as {
  chapter_label: string; verses: Array<{ chapter: number; verse: number; display_number: string; anchor: string; text: string }>;
};
const aq = json('anchors/aq-article-I-2-3.json') as {
  key: string; part: string; part_name: string; question: number; question_title: string; article: number; title: string;
  blocks: Array<{ index: number; text: string }>;
};

/** The host side of EC (what the G4 content API will emit): the heading, then one block per verse at its anchor. */
function genesis1(): BookDocument {
  const chapter = chapterFromBlocks(0, ec.chapter_label, [
    { markdown: `### ${ec.chapter_label}`, path: '1' },
    ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number })),
  ]);
  return { title: 'Genesis', chapters: [chapter], finishChapterIndex: null, revisionId: 'ec:2' };
}

/** Aquinas: Part › Question › Article; the article's heading and paragraphs at "I.2.3" and "I.2.3.<n>". */
function summaI23(): BookDocument {
  const base = `${aq.part}.${aq.question}.${aq.article}`;
  const chapter = chapterFromBlocks(0, aq.title, aq.blocks.map((b) => (b.index === 0
    ? { markdown: `### ${b.text}`, path: base }
    : { markdown: b.text, path: `${base}.${b.index}` })));
  const toc: TocNode[] = [{ id: aq.part, title: aq.part_name, chapterIndex: 0, children: [
    { id: `${aq.part}.${aq.question}`, title: aq.question_title, chapterIndex: 0, children: [
      { id: base, title: aq.title, chapterIndex: 0, path: base, children: [] },
    ] },
  ] }];
  return { title: aq.question_title, chapters: [chapter], finishChapterIndex: null, revisionId: 'aq:summa-1920', toc };
}

describe('EC Genesis 1 (31 verses) round-trips into the document with its paths intact', () => {
  const doc = genesis1();
  const ch = doc.chapters[0];

  test('the chapter carries 32 blocks: the heading at "1", then verses 1:1 … 1:31, each with a verse marker', () => {
    expect(ec.verses).toHaveLength(31);
    expect(ch.blocks!.map((b) => b.path)).toEqual(['1', ...ec.verses.map((v) => v.anchor)]);
    expect(ch.blocks![0].markdown).toBe('### {#1}Chapter 1');
    expect(ch.blocks![26].markdown).toBe(`{v:1:26}${ec.verses[25].text}`);
    expect(verseMarks(ch.markdown)).toEqual(ec.verses.map((v) => ({ path: v.anchor, label: v.display_number })));
    expect(chapterVerses(doc)[0]).toHaveLength(31);
  });

  test('the paths survive the document travelling as JSON and as Markdown alone', () => {
    const back = JSON.parse(JSON.stringify(doc)) as BookDocument;
    expect(back).toEqual(doc);
    // Markdown alone: the blocks and their paths are recovered from the text, identical to the ones the host wrote.
    expect(splitBlocks(ch.markdown)).toEqual(ch.blocks);
    const parsed = parseBook(`### ${ec.chapter_label}\n\n${ch.blocks!.slice(1).map((b) => b.markdown).join('\n\n')}`, 'Genesis');
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0].title).toBe('Chapter 1');
    expect(parsed.chapters[0].blocks!.map((b) => b.path)).toEqual(ec.verses.map((v) => v.anchor));
    expect(documentHasAnchors(parsed)).toBe(true);
  });

  test('the text is unchanged: markers removed, every verse reads exactly as served; markers do not count as words', () => {
    expect(chapterBlocks(ch).slice(1).map((b) => stripAnchors(b.markdown))).toEqual(ec.verses.map((v) => v.text.trim()));
    expect(ch.wordCount).toBe(wordCount(`### ${ec.chapter_label}`) + ec.verses.reduce((n, v) => n + wordCount(v.text), 0));
  });

  test('findAnchor locates a verse; unknown and malformed paths are null', () => {
    expect(findAnchor(doc, '1:26')).toEqual({ chapterIndex: 0, block: 26 });
    expect(findAnchor(doc, '1')).toEqual({ chapterIndex: 0, block: 0 });
    expect(findAnchor(doc, '1:32')).toBeNull();
    expect(findAnchor(doc, '1:26"]')).toBeNull();
  });

  test('the real EC word timing resolves onto the document\'s own block paths (no host-supplied blockPaths)', () => {
    const timing = fromEcTimings(json('timing/ec-v1-brenton-ch1-timings.json'))!;
    const paths = doc.chapters.map((c) => chapterBlocks(c).map((b) => b.path ?? ''));
    expect(timingTokens(timing, paths)).toHaveLength(timing.tokens.length);
  });
});

describe('a Summa article round-trips into the document with its paths intact', () => {
  const doc = summaI23();
  const ch = doc.chapters[0];

  test('heading at "I.2.3", paragraphs at "I.2.3.1" … "I.2.3.11", silent anchors (no verse numbers)', () => {
    expect(aq.blocks).toHaveLength(12);
    expect(ch.blocks!.map((b) => b.path)).toEqual(['I.2.3', ...aq.blocks.slice(1).map((b) => `I.2.3.${b.index}`)]);
    expect(leadingPath(ch.blocks![4].markdown)).toBe('I.2.3.4');
    expect(ch.blocks![4].markdown.startsWith('{#I.2.3.4}I answer that')).toBe(true);
    expect(verseMarks(ch.markdown)).toEqual([]);
  });

  test('JSON and Markdown round trips keep every path; the text is unchanged', () => {
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
    expect(splitBlocks(ch.markdown)).toEqual(ch.blocks);
    expect(chapterBlocks(ch).map((b) => stripAnchors(b.markdown))).toEqual(aq.blocks.map((b, i) => (i === 0 ? `### ${b.text}` : b.text)));
    expect(findAnchor(doc, 'I.2.3.4')).toEqual({ chapterIndex: 0, block: 4 });
  });

  test('the navigation tree is Part › Question › Article', () => {
    const flat = flattenToc(bookToc(doc)).map(({ node, depth }) => [depth, node.title, node.path ?? null]);
    expect(flat).toEqual([
      [0, 'First Part (Prima Pars)', null],
      [1, 'The existence of God', null],
      [2, 'Article 3. Whether God exists?', 'I.2.3'],
    ]);
  });
});

describe('contract details', () => {
  test('a document without a host tree gets one from its parts', () => {
    const doc = parseBook('## Book One (Part I)\n\n### One\n\nA.\n\n### Two\n\nB.\n\n## Coda\n\nC.', 'T', 'hierarchical-v2');
    const flat = flattenToc(bookToc(doc)).map(({ node, depth }) => [depth, node.title, node.chapterIndex]);
    expect(flat).toEqual([[0, 'Book One (Part I)', 0], [1, 'One', 0], [1, 'Two', 1], [0, 'Coda', 2]]);
    expect(documentHasAnchors(doc)).toBe(false);
    expect(doc.chapters.every((c) => c.blocks === undefined)).toBe(true);
  });

  test('verse markers: explicit labels only when they differ; a mid-paragraph verse is found in its block', () => {
    expect(verseMarker('1:26')).toBe('{v:1:26}');
    expect(verseMarker('1:26', '26a')).toBe('{v:1:26|26a}');
    expect(() => verseMarker('bad path')).toThrow();
    const doc: BookDocument = { title: 'T', finishChapterIndex: null, chapters: [
      { index: 0, title: 'One', markdown: '{v:1:1}In the beginning. {v:1:2|2a}And the earth.', wordCount: 5 },
    ] };
    expect(verseMarks(doc.chapters[0].markdown)).toEqual([{ path: '1:1', label: '1' }, { path: '1:2', label: '2a' }]);
    expect(findAnchor(doc, '1:2')).toEqual({ chapterIndex: 0, block: 0 });
  });
});
