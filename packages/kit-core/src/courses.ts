/**
 * Course documents (one-app G3d): lessons read in the paged reader. Pure functions, no DOM, no dependencies.
 *
 * A course is a work whose chapters are lessons. Each lesson is blocks with roles (headings, paragraphs, list items, a
 * Q&A reveal), then its sources and readings, and optionally a recording with the server's access verdict and timing.
 * `courseBookDocument` turns it into the `BookDocument` the reader already reads, every block keeping the path it was born
 * with ("L4.2" lesson 4, block 2), so read-along, positions, "Go to" and notes work on lessons as on any text.
 *
 * The server decides access. A preview lesson carries only the blocks the viewer may read, and its access label ("17
 * more paragraphs in the full lesson") is drawn where the rest would be, in the hold style. A locked lesson carries none.
 * The client derives nothing: it renders what it is given.
 */
import { chapterFromBlocks, isAnchorPath, isBlockRole, stripAnchors, type BlockSource } from './anchors';
import { parseAccess } from './annotations';
import { parseTiming } from './timing';
import type {
  BookDocument, Chapter, ContentAudio, CourseDocument, Lesson, LessonBlock, LessonBlockKind, LessonList, LessonReading,
  Playlist, TocNode, Track,
} from './types';

export const LESSON_BLOCK_KINDS: readonly LessonBlockKind[] = ['heading', 'paragraph', 'item', 'qa'];

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Text as inline Markdown that renders exactly as written: Markdown punctuation is escaped (so a `*` or a `{` in the text
 * never becomes emphasis or an anchor marker), line breaks become spaces, and a leading `#`, `>`, list marker or number
 * cannot start a block.
 */
export function escapeInline(text: string): string {
  const flat = (text || '').replace(/\s*\n\s*/g, ' ');
  return flat
    .replace(/[\\`*_[\]{}<>~|&!]/g, (c) => `\\${c}`)
    .replace(/^(\s*)([#+=-])/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/, '$1\\$2');
}

/** The plain text of inline Markdown (escapes undone, emphasis marks and anchor markers dropped), for titles and lists. */
export function inlineText(markdown: string): string {
  return stripAnchors(markdown || '')
    .replace(/^#{1,6}[ \t]+/, '')
    .replace(/(^|[^\\])(\*{1,3}|_{1,3})/g, '$1')
    .replace(/\\([\\`*_[\]{}<>~|&!#+=.)-])/g, '$1')
    .replace(/&#123;/g, '{').replace(/&#125;/g, '}')
    .trim();
}

/**
 * Markdown received from a server, made safe to place as one inline block: line breaks become spaces (so it can never
 * open a second block), every brace is written as an entity (so no `{#path}`, `{v:path}`, `{.role}` or `{hold:…}` marker
 * can come from the text, whatever escapes precede it), and a leading heading, quote, list, rule or code-fence marker is
 * escaped. Emphasis and other inline Markdown are kept.
 */
export function inlineMarkdown(markdown: string): string {
  const flat = (markdown || '').replace(/\s+/g, ' ').trim();
  let t = '';
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i];
    if (c === '\\' && i + 1 < flat.length) {
      const n = flat[i + 1];
      t += n === '{' ? '&#123;' : n === '}' ? '&#125;' : `\\${n}`;
      i += 1;
    } else t += c === '{' ? '&#123;' : c === '}' ? '&#125;' : c;
  }
  if (/^([*_-])(\s*\1){2,}\s*$/.test(t)) return `\\${t}`;
  t = t.replace(/^(#{1,6}(?:\s|$)|>|[+*-](?:\s|$)|`{3,}|~{3,})/, (m) => `\\${m}`).replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2');
  return t;
}

export type CourseDropReason = 'invalid' | 'duplicate-path' | 'bad-kind' | 'bad-answer' | 'bad-audio';

export interface ParsedCourse {
  course: CourseDocument | null;
  /** What was left out and why (a host logs it); `path` is the block's or lesson's path when it had one. */
  dropped: Array<{ path: string | null; reason: CourseDropReason }>;
}

function parseAudio(raw: unknown): ContentAudio | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.url) || !num(r.durationSeconds) || r.durationSeconds < 0) return null;
  const out: ContentAudio = { url: r.url, durationSeconds: r.durationSeconds };
  if (r.access !== undefined && r.access !== null) out.access = parseAccess(r.access);
  if ('timing' in r) out.timing = r.timing ? parseTiming(r.timing) : null;
  return out;
}
export { parseAudio as parseContentAudio };

/**
 * A course as received (from the content API, a cache or a download), checked field by field. A block with a bad or
 * repeated path, an unknown kind or a Q&A without an answer is dropped and reported; a lesson without a valid id is
 * dropped; access is re-read fail-closed (a missing state is `locked`). Null when the course itself is unusable.
 */
export function parseCourse(raw: unknown): ParsedCourse {
  const dropped: ParsedCourse['dropped'] = [];
  if (!raw || typeof raw !== 'object') return { course: null, dropped };
  const r = raw as Record<string, unknown>;
  if (!str(r.id) || typeof r.title !== 'string' || !Array.isArray(r.lessons)) return { course: null, dropped };
  const lessonIds = new Set<string>();
  // One path space for the whole course: a block of one lesson can never shadow another lesson's.
  const paths = new Set<string>();
  const lessons: Lesson[] = [];
  for (const l of r.lessons as unknown[]) {
    const lr = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
    if (!isAnchorPath(lr.id) || lessonIds.has(lr.id) || !num(lr.n) || typeof lr.title !== 'string') {
      dropped.push({ path: isAnchorPath(lr.id) ? lr.id : null, reason: isAnchorPath(lr.id) && lessonIds.has(lr.id) ? 'duplicate-path' : 'invalid' });
      continue;
    }
    lessonIds.add(lr.id);
    const lessonId = lr.id;
    // The paths the kit writes itself are reserved; every path in the lesson starts with the lesson id.
    for (const own of ['sources', 'readings', 'rest']) paths.add(`${lessonId}.${own}`);
    const ownPath = (p: unknown): p is string => isAnchorPath(p) && p.startsWith(`${lessonId}.`);
    const takePath = (p: unknown): p is string => {
      if (!ownPath(p)) { dropped.push({ path: isAnchorPath(p) ? p : null, reason: 'invalid' }); return false; }
      if (paths.has(p)) { dropped.push({ path: p, reason: 'duplicate-path' }); return false; }
      paths.add(p);
      return true;
    };
    const blocks: LessonBlock[] = [];
    for (const b of Array.isArray(lr.blocks) ? lr.blocks as unknown[] : []) {
      const br = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
      if (!(LESSON_BLOCK_KINDS as readonly string[]).includes(br.kind as string)) { dropped.push({ path: isAnchorPath(br.path) ? br.path : null, reason: 'bad-kind' }); continue; }
      if (typeof br.markdown !== 'string') { dropped.push({ path: isAnchorPath(br.path) ? br.path : null, reason: 'invalid' }); continue; }
      const kind = br.kind as LessonBlockKind;
      let answer: LessonBlock['answer'] = null;
      if (kind === 'qa') {
        const a = Array.isArray(br.answer) ? br.answer as unknown[] : [];
        const ok = a.length > 0 && a.every((x) => x && typeof x === 'object' && isAnchorPath((x as Record<string, unknown>).path)
          && typeof (x as Record<string, unknown>).markdown === 'string');
        if (!ok) { dropped.push({ path: isAnchorPath(br.path) ? br.path : null, reason: 'bad-answer' }); continue; }
        answer = (a as Array<{ path: string; markdown: string }>).map((x) => ({ path: x.path, markdown: inlineMarkdown(x.markdown) }));
        // Every path of the Q&A is checked before any is taken, so a refused Q&A uses none of them.
        const all = [br.path, ...answer.map((x) => x.path)];
        if (!all.every(ownPath)) { dropped.push({ path: isAnchorPath(br.path) ? br.path : null, reason: 'invalid' }); continue; }
        if (new Set(all).size !== all.length || all.some((p) => paths.has(p as string))) { dropped.push({ path: br.path as string, reason: 'duplicate-path' }); continue; }
        for (const p of all) paths.add(p as string);
      } else if (!takePath(br.path)) continue;
      const block: LessonBlock = { path: br.path as string, kind, markdown: inlineMarkdown(br.markdown) };
      if (kind === 'heading') block.level = num(br.level) ? Math.max(1, Math.min(4, Math.round(br.level))) : 2;
      if ((kind === 'item' || kind === 'qa') && typeof br.marker === 'string' && br.marker) block.marker = br.marker;
      if (isBlockRole(br.role)) block.role = br.role;
      if (answer) block.answer = answer;
      blocks.push(block);
    }
    const list = <T,>(raw: unknown, item: (x: Record<string, unknown>) => T | null): LessonList<T> | null => {
      if (!raw || typeof raw !== 'object') return null;
      const lr2 = raw as Record<string, unknown>;
      if (typeof lr2.label !== 'string' || !Array.isArray(lr2.items)) return null;
      const items = (lr2.items as unknown[]).map((x) => (x && typeof x === 'object' ? item(x as Record<string, unknown>) : null)).filter((x): x is T => x !== null);
      return items.length ? { label: lr2.label, items } : null;
    };
    const sources = list(lr.sources, (x) => (typeof x.markdown === 'string' && takePath(x.path) ? { path: x.path as string, markdown: inlineMarkdown(x.markdown) } : null));
    const readings = list<LessonReading>(lr.readings, (x) => {
      if (typeof x.title !== 'string' || typeof x.reference !== 'string' || !takePath(x.path)) return null;
      const t = x.target as Record<string, unknown> | null | undefined;
      const target = t && isAnchorPath(t.path) ? { workId: str(t.workId) ? t.workId : null, path: t.path } : null;
      return { path: x.path as string, title: x.title, reference: x.reference, target };
    });
    let audio: ContentAudio | null = null;
    if (lr.audio !== undefined && lr.audio !== null) {
      audio = parseAudio(lr.audio);
      if (!audio) dropped.push({ path: lr.id, reason: 'bad-audio' });
    }
    lessons.push({
      id: lr.id, n: lr.n, title: lr.title,
      goal: typeof lr.goal === 'string' ? lr.goal : null,
      minutes: num(lr.minutes) ? lr.minutes : null,
      access: parseAccess(lr.access), blocks, sources, readings, audio,
    });
  }
  return {
    course: {
      id: r.id, title: r.title, summary: typeof r.summary === 'string' ? r.summary : null,
      revisionId: str(r.revisionId) ? r.revisionId : null, access: parseAccess(r.access), lessons,
    },
    dropped,
  };
}

/** The path of the notice drawn where a preview or locked lesson's remaining blocks would be. */
export const lessonRestPath = (lesson: Lesson) => `${lesson.id}.rest`;

/** A lesson as the reader's chapter: every block at its path, the Q&A as question + answer blocks, then sources and readings. */
export function lessonChapter(lesson: Lesson, index: number): Chapter {
  const src: BlockSource[] = [];
  for (const b of lesson.blocks) {
    const role = b.role ?? null;
    if (b.kind === 'heading') src.push({ markdown: `${'#'.repeat(b.level ?? 2)} ${b.markdown}`, path: b.path, role });
    else if (b.kind === 'item') src.push({ markdown: b.marker ? `${escapeInline(b.marker)} ${b.markdown}` : b.markdown, path: b.path, role });
    else if (b.kind === 'qa') {
      src.push({ markdown: b.marker ? `${escapeInline(b.marker)} ${b.markdown}` : b.markdown, path: b.path, role: 'question' });
      for (const a of b.answer ?? []) src.push({ markdown: a.markdown, path: a.path, role: 'answer' });
    } else src.push({ markdown: b.markdown, path: b.path, role });
  }
  if (lesson.access.state !== 'free' && lesson.access.label) {
    src.push({ markdown: escapeInline(lesson.access.label), hold: { from: lessonRestPath(lesson) } });
  }
  if (lesson.sources) {
    src.push({ markdown: `### ${escapeInline(lesson.sources.label)}`, path: `${lesson.id}.sources` });
    for (const s of lesson.sources.items) src.push({ markdown: s.markdown, path: s.path });
  }
  if (lesson.readings) {
    src.push({ markdown: `### ${escapeInline(lesson.readings.label)}`, path: `${lesson.id}.readings` });
    for (const rd of lesson.readings.items) {
      const ref = rd.reference.trim();
      src.push({ markdown: ref ? `*${escapeInline(ref)}*: ${escapeInline(rd.title.trim())}` : escapeInline(rd.title.trim()), path: rd.path });
    }
  }
  return chapterFromBlocks(index, lesson.title, src);
}

/**
 * The course as a `BookDocument`: one chapter per lesson, in order, and a navigation tree of lessons with their sections
 * (level-2 headings), so the reader's Contents and "Go to" work on a course as on a book.
 */
export function courseBookDocument(course: CourseDocument): BookDocument {
  const chapters = course.lessons.map((l, i) => lessonChapter(l, i));
  const toc: TocNode[] = course.lessons.map((l, i) => ({
    id: l.id, title: l.title, chapterIndex: i, path: l.blocks[0]?.path,
    children: l.blocks.filter((b) => b.kind === 'heading' && (b.level ?? 2) === 2)
      .map((b) => ({ id: b.path, title: inlineText(b.markdown), chapterIndex: i, path: b.path, children: [] })),
  }));
  return { title: course.title, chapters, finishChapterIndex: chapters.length ? chapters.length - 1 : null, revisionId: course.revisionId ?? null, toc };
}

/** A recording as a player track carrying the server's access verdict (absent access: no gate). */
export function contentTrack(id: string, index: number, title: string, audio: ContentAudio): Track {
  const track: Track = { id, index, title, source: { kind: 'url', url: audio.url }, durationSeconds: audio.durationSeconds, backMatter: false };
  if (audio.access) track.access = audio.access;
  return track;
}

/**
 * The course's recordings as one playlist, in lesson order. A lesson without a recording has no track. A recording
 * without its own access verdict takes the lesson's, so a locked lesson's recording is refused by the player.
 */
export function coursePlaylist(course: CourseDocument): Playlist {
  const tracks: Track[] = [];
  for (const l of course.lessons) {
    if (!l.audio) continue;
    tracks.push(contentTrack(`${course.id}:${l.id}`, tracks.length, l.title, { ...l.audio, access: l.audio.access ?? l.access }));
  }
  return { id: course.id, title: course.title, tracks, finishTrackIndex: tracks.length ? tracks.length - 1 : null };
}
