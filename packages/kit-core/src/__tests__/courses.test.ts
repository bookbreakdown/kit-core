/**
 * Course documents (one-app G3d, chunk 3d.1) on the real lessons: EC Foundation lesson 1 (free, narrated, with a Check
 * yourself / Answers pair), EC "How the Ethiopian Canon Developed" lesson 1 (a guest preview), Learn Aquinas "The Angelic
 * Doctor on Angels" lessons 1 (open, three review questions, sources, readings, an audio preview) and 2 (locked).
 */
import {
  chapterBlocks, courseBookDocument, coursePlaylist, escapeInline, findAnchor, inlineMarkdown, inlineText, verseMarks, lessonRestPath, parseCourse,
  resolveTiming, splitBlocks, stripAnchors, timingMatchRate, type CourseDocument,
} from '..';
import { aqCourse, aqLesson, ecCourse, ecLesson, fixture, type AqLesson, type EcLesson, type EcLessonAudio } from '../../fixtures/courses/adapter';

const ecL1 = ecLesson(fixture('courses/ec-foundation-l1.json') as EcLesson, fixture('courses/ec-foundation-l1-audio.json') as EcLessonAudio);
const ecFoundation = ecCourse('foundation', 'Foundation', [ecL1], 'course-foundation');
const ecPreview = ecLesson(fixture('courses/ec-canon-dev-l1.json') as EcLesson, fixture('courses/ec-canon-dev-l1-audio.json') as EcLessonAudio);
const aq1 = aqLesson(fixture('courses/aq-angels-l1.json') as AqLesson);
const aq2 = aqLesson(fixture('courses/aq-angels-l2.json') as AqLesson);
const angels = aqCourse('course-aquinas-angels', 'The Angelic Doctor on Angels', [aq1, aq2], { state: 'preview', label: '1 of 7 lessons open' });
const paths = (doc: ReturnType<typeof courseBookDocument>, i: number) => chapterBlocks(doc.chapters[i]).map((b) => b.path ?? '');

describe('a course read as a book: EC Foundation lesson 1', () => {
  const doc = courseBookDocument(ecFoundation);
  const ch = doc.chapters[0];

  test('every block keeps the path born from its server id, in reading order; the Q&A pairs each question with its answer', () => {
    expect(doc.revisionId).toBe('ec:course-foundation');
    expect(ch.title).toBe("It's Not Just a Bible With Extra Books");
    const p = paths(doc, 0);
    expect(p.slice(0, 4)).toEqual(['L1.0', 'L1.1', 'L1.2', 'L1.3']);
    // Check yourself (p018), then each question (p019–p021) followed by its answer (p023–p025); the "Answers" heading (p022) is folded in.
    expect(p.slice(p.indexOf('L1.18'))).toEqual(['L1.18', 'L1.19', 'L1.23', 'L1.20', 'L1.24', 'L1.21', 'L1.25', 'L1.sources', 'L1.src1', 'L1.src2', 'L1.src3', 'L1.src4']);
    const roles = Object.fromEntries(chapterBlocks(ch).map((b) => [b.path, b.role ?? null]));
    expect([roles['L1.19'], roles['L1.23'], roles['L1.20'], roles['L1.24']]).toEqual(['question', 'answer', 'question', 'answer']);
    expect(ch.markdown).toContain('{.question}{#L1.19}1\\. What three questions should be kept separate');
    expect(ch.markdown).toContain('{.answer}{#L1.23}Which books are included, which source or textual form');
    expect(ch.markdown).toContain('## {#L1.3}Begin with a collection');
    expect(ch.markdown).toContain('{#L1.1}**Learning goal:** Distinguish a church');
    // Splitting the Markdown again (a download, a cache) gives the same paths: the document carries them in its text.
    expect(splitBlocks(ch.markdown).map((b) => b.path)).toEqual(p);
  });

  test('the tree of contents lists the lesson and its sections; Go to finds any block', () => {
    expect(doc.toc!.map((n) => n.title)).toEqual(["It's Not Just a Bible With Extra Books"]);
    expect(doc.toc![0].children.map((n) => `${n.path} ${n.title}`)).toEqual([
      'L1.3 Begin with a collection', 'L1.7 A familiar passage across two books', 'L1.11 What the number describes',
      'L1.15 Read descriptions at their proper level', 'L1.18 Check yourself',
    ]);
    expect(findAnchor(doc, 'L1.24')).toEqual({ chapterIndex: 0, block: paths(doc, 0).indexOf('L1.24') });
  });

  test('the lesson recording plays through the player with its access; its timing lands on the lesson blocks', () => {
    const pl = coursePlaylist(ecFoundation);
    expect(pl.tracks).toHaveLength(1);
    expect(pl.tracks[0]).toMatchObject({ id: 'bk_ec_course_foundation:L1', title: "It's Not Just a Bible With Extra Books", durationSeconds: 390.576,
      source: { kind: 'url', url: expect.stringMatching(/course-foundation-01\.mp3$/) }, access: { state: 'free' } });
    const timing = ecL1.audio!.timing!;
    expect(timing.granularity).toBe('block');
    const tokens = resolveTiming(timing, [paths(doc, 0)]);
    // Every narrated block is a block of the lesson (answers included: the narration reveals them), except the spoken
    // "Answers" heading (p022), which the Q&A folds away: 25 of 26 cues, well over the read-along minimum.
    const missing = timing.granularity === 'block' ? timing.cues.filter((c) => !tokens.some((t) => t[0] === c[2])).map((c) => c[2]) : [];
    expect(missing).toEqual(['L1.22']);
    expect(timingMatchRate(timing, tokens)).toBeCloseTo(25 / 26);
    expect(tokens.find((t) => t[0] === 'L1.23')).toBeTruthy();
  });
});

describe('a guest preview lesson: EC "How the Ethiopian Canon Developed" lesson 1', () => {
  const doc = courseBookDocument(ecCourse('canon-development', 'How the Ethiopian Canon Developed', [ecPreview], 'course-canon-development', { state: 'preview' }));

  test('only the blocks the server sent, then its own notice where the rest would be; the offer key for the host', () => {
    expect(ecPreview.access).toEqual({ state: 'preview', label: '17 more paragraphs in the full lesson', offerKey: 'ec-unlock' });
    const blocks = chapterBlocks(doc.chapters[0]);
    expect(blocks.filter((b) => !b.hold && !/^L1\.src/.test(b.path ?? '') && b.path !== 'L1.sources')).toHaveLength(4);
    const notice = blocks.find((b) => b.hold)!;
    expect(notice.path).toBe(lessonRestPath(ecPreview));
    expect(stripAnchors(notice.markdown)).toBe('17 more paragraphs in the full lesson');
  });

  test('its recording is a preview cut by the server: 53.097 s free, 3 s fade, the 18.1 s spot, offer ec-unlock', () => {
    expect(coursePlaylist({ id: 'c', title: 'c', access: { state: 'preview' }, lessons: [ecPreview] }).tracks[0].access).toEqual({
      state: 'preview', freeUntilSeconds: 53.097, fadeSeconds: 3, offerKey: 'ec-unlock',
      commercial: { id: 'ec-unlock-v1', url: expect.stringMatching(/commercial-v1\.mp3$/), durationSeconds: 18.1, label: 'Clear Text Editions' },
    });
  });
});

describe('Learn Aquinas: The Angelic Doctor on Angels', () => {
  const doc = courseBookDocument(angels);

  test('lesson 1: title, body sections, the three review questions with revealable answers, sources, readings', () => {
    const ch = doc.chapters[0];
    const p = paths(doc, 0);
    expect(p[0]).toBe('L1.0');
    expect(p.slice(1, 22)).toEqual(Array.from({ length: 21 }, (_, i) => `L1.${i + 1}`));
    expect(p.slice(22)).toEqual(['L1.questions', 'L1.q1', 'L1.q1.a1', 'L1.q2', 'L1.q2.a1', 'L1.q3', 'L1.q3.a1',
      'L1.sources', 'L1.src1', 'L1.src2', 'L1.src3', 'L1.readings', 'L1.rd1', 'L1.rd2', 'L1.rd3']);
    expect(ch.markdown).toContain('{.question}{#L1.q1}1\\. Why does Aquinas hold that a being whose nature is to understand cannot have matter?');
    expect(ch.markdown).toContain('{.answer}{#L1.q1.a1}Every being acts in keeping with its nature, and understanding is a wholly immaterial act.');
    // Italic spans stay emphasis; the reading names its article in the Summa by path.
    expect(ch.markdown).toContain('{#L1.src1}*Summa Theologiae* I, q. 50, a. 1: whether an angel is altogether incorporeal');
    expect(ch.markdown).toContain('{#L1.rd1}*ST I, q\\. 50, a\\. 1*: Whether an angel is altogether incorporeal?'.replace(/\\\./g, '.'));
    expect(aq1.readings!.items.map((r) => r.target)).toEqual([{ workId: null, path: 'I.50.1' }, { workId: null, path: 'I.50.2' }, { workId: null, path: 'I.51.1' }]);
    expect(doc.toc![0].children.map((n) => n.title)).toEqual(['A creature without a body', 'Spirit without matter', 'What an angel still lacks',
      'Why we have bodies and angels do not', 'Questions']);
  });

  test('lesson 2 is locked: its title and the server\'s words, no body, no recording', () => {
    expect(aq2.access).toEqual({ state: 'locked', label: 'Included with Learn Thomas Aquinas', offerKey: 'catalogue:aquinas' });
    const blocks = chapterBlocks(doc.chapters[1]);
    expect(blocks.map((b) => b.path)).toEqual(['L2.0', 'L2.rest']);
    expect(stripAnchors(blocks[1].markdown)).toBe('Included with Learn Thomas Aquinas');
    expect(blocks[1].hold).toEqual({ from: 'L2.rest' });
  });

  test('the course playlist: lesson 1\'s preview (69.5 s, 3 s fade, the 18.4 s spot); lesson 2 has no recording', () => {
    const pl = coursePlaylist(angels);
    expect(pl.tracks.map((t) => t.id)).toEqual(['bk_aq_course-aquinas-angels:L1']);
    expect(pl.tracks[0].access).toMatchObject({ state: 'preview', freeUntilSeconds: 69.5, fadeSeconds: 3, offerKey: 'catalogue:aquinas',
      commercial: { id: 'aquinas-unlock-v1', durationSeconds: 18.4 } });
  });
});

describe('the course contract as received', () => {
  test('a round trip through JSON parses to the same course', () => {
    const { course, dropped } = parseCourse(JSON.parse(JSON.stringify(angels)));
    expect(dropped).toEqual([]);
    expect(course).toEqual({ ...angels, summary: null });
  });

  test('bad blocks are dropped and reported, never guessed; access fails closed', () => {
    const raw = { id: 'c', title: 'C', lessons: [
      { id: 'L1', n: 1, title: 'One', access: { state: 'free' }, blocks: [
        { path: 'L1.0', kind: 'heading', markdown: 'One', level: 9 },
        { path: 'L1.1', kind: 'sermon', markdown: 'x' },
        { path: 'L1.0', kind: 'paragraph', markdown: 'dup' },
        { path: 'L1.2', kind: 'qa', markdown: 'Q?', answer: [] },
        { path: 'bad path', kind: 'paragraph', markdown: 'x' },
        { path: 'L1.3', kind: 'qa', markdown: 'Q?', answer: [{ path: 'L1.3.a', markdown: 'A.' }] },
      ], audio: { url: '', durationSeconds: 3 } },
      { id: 'L1', n: 2, title: 'Dup', blocks: [] },
      { id: 'L3', n: 3, title: 'No access', blocks: [] },
    ] };
    const { course, dropped } = parseCourse(raw);
    expect(dropped).toEqual([
      { path: 'L1.1', reason: 'bad-kind' }, { path: 'L1.0', reason: 'duplicate-path' }, { path: 'L1.2', reason: 'bad-answer' },
      { path: null, reason: 'invalid' }, { path: 'L1', reason: 'bad-audio' }, { path: 'L1', reason: 'duplicate-path' },
    ]);
    expect(course!.lessons.map((l) => l.id)).toEqual(['L1', 'L3']);
    expect(course!.lessons[0].blocks.map((b) => `${b.path}:${b.kind}:${b.level ?? ''}`)).toEqual(['L1.0:heading:4', 'L1.3:qa:']);
    expect(course!.lessons[1].access).toEqual({ state: 'locked' });
    expect(course!.access).toEqual({ state: 'locked' });
    expect(parseCourse(null).course).toBeNull();
  });

  test('review: server Markdown cannot inject a role, an anchor or a second block (inlineMarkdown at the parse boundary)', () => {
    const { course } = parseCourse({ id: 'c', title: 'C', lessons: [{ id: 'L1', n: 1, title: 'One', access: { state: 'free' }, blocks: [
      { path: 'L1.1', kind: 'paragraph', markdown: '{.answer}secret {v:L1.9} x\n\n# {#L1.99}injected' },
      { path: 'L1.2', kind: 'paragraph', markdown: '\\\\{v:L9.9|ab}' },
      { path: 'L1.3', kind: 'paragraph', markdown: '```' },
      { path: 'L1.4', kind: 'paragraph', markdown: '**Learning goal:** keep *this*' },
    ] }] });
    const ch = courseBookDocument(course!).chapters[0];
    // One block per lesson block, no role, no anchor but the four born paths, no verse marker.
    expect(splitBlocks(ch.markdown).map((b) => `${b.path}:${b.role ?? '-'}`)).toEqual(['L1.1:-', 'L1.2:-', 'L1.3:-', 'L1.4:-']);
    expect(verseMarks(ch.markdown)).toEqual([]);
    expect(findAnchor(courseBookDocument(course!), 'L1.99')).toBeNull();
    expect(course!.lessons[0].blocks.map((b) => b.markdown)).toEqual([
      '&#123;.answer&#125;secret &#123;v:L1.9&#125; x # &#123;#L1.99&#125;injected', '\\\\&#123;v:L9.9|ab&#125;', '\\```', '**Learning goal:** keep *this*']);
    expect(inlineText(course!.lessons[0].blocks[0].markdown)).toBe('{.answer}secret {v:L1.9} x # {#L1.99}injected');
    expect(inlineMarkdown('# Heading')).toBe('\\# Heading');
    expect(inlineMarkdown('***')).toBe('\\***');
    expect(inlineMarkdown(escapeInline('a {b}'))).toBe('a &#123;b&#125;');
  });

  test('review: one path space per course; generated paths are reserved; a refused Q&A uses none of its paths', () => {
    const { course, dropped } = parseCourse({ id: 'c', title: 'C', lessons: [
      { id: 'L1', n: 1, title: 'One', access: { state: 'free' }, blocks: [
        { path: 'L1.1', kind: 'paragraph', markdown: 'a' },
        { path: 'L1.sources', kind: 'paragraph', markdown: 'clash' },
        { path: 'L1.q', kind: 'qa', markdown: 'Q?', answer: [{ path: 'L1.qa1', markdown: 'A' }, { path: 'L1.1', markdown: 'dup' }] },
        { path: 'L1.qa1', kind: 'paragraph', markdown: 'kept' },
      ] },
      { id: 'L2', n: 2, title: 'Two', access: { state: 'free' }, blocks: [
        { path: 'L1.1', kind: 'paragraph', markdown: 'another lesson\'s path' },
        { path: 'L2.1', kind: 'paragraph', markdown: 'b' },
      ] },
    ] });
    expect(dropped).toEqual([{ path: 'L1.sources', reason: 'duplicate-path' }, { path: 'L1.q', reason: 'duplicate-path' }, { path: 'L1.1', reason: 'invalid' }]);
    expect(course!.lessons.map((l) => l.blocks.map((b) => b.path))).toEqual([['L1.1', 'L1.qa1'], ['L2.1']]);
  });

  test('server text renders as written: Markdown and anchor syntax in it is escaped, and inlineText undoes it', () => {
    const tricky = '{.prayer}{#X}* 1. <b>#not a heading</b> _x_ {v:1:1}';
    const md = escapeInline(tricky);
    expect(splitBlocks(md)[0]).toEqual({ markdown: md });
    expect(stripAnchors(md)).toBe(md);
    expect(inlineText(md)).toBe(tricky);
    expect(escapeInline('12. Twelve')).toBe('12\\. Twelve');
    expect(escapeInline('# Hash')).toBe('\\# Hash');
  });
});

export type { CourseDocument };
