import { bookToc } from '../anchors';
import { shownTitle } from '../chapter-contract';
import { parseBook } from '../parse-book';

const raw = 'To my mother.\n\n### Chapter I\n\nIt began.';

describe('the made-up "Front matter" opening', () => {
  it('is shown as the book title in the contents, and keeps its own name in the document', () => {
    const doc = parseBook(raw, 'The Trail of Deception', 'hierarchical-v2');
    expect(doc.chapters.map((c) => c.title)).toEqual(['Front matter', 'Chapter I']);
    expect(doc.chapters.map((c) => shownTitle(c, doc.title))).toEqual(['The Trail of Deception', 'Chapter I']);
    expect(bookToc(doc).map((n) => n.title)).toEqual(['The Trail of Deception', 'Chapter I']);
  });

  it('leaves a real heading of that name alone', () => {
    const doc = parseBook('## Front matter\n\nWords.\n\n### Chapter I\n\nMore.', 'A Book', 'hierarchical-v2');
    expect(bookToc(doc)[0].title).toBe('Front matter');
  });

  it("leaves the documents other apps build alone: no heading level, or the host's own tree", () => {
    const chapter = { index: 0, title: 'Front matter', markdown: 'x', wordCount: 1 };
    const doc = { title: 'Genesis', chapters: [chapter], finishChapterIndex: null };
    expect(shownTitle(chapter, 'Genesis')).toBe('Front matter');
    expect(bookToc(doc)[0].title).toBe('Front matter');
    const toc = [{ id: 'a', title: 'Front matter', chapterIndex: 0, children: [] }];
    expect(bookToc({ ...doc, toc })).toBe(toc);
  });
});
