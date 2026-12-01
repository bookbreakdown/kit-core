/**
 * Test-only: maps the live EC and Learn Aquinas course payloads (guest GETs, 2026-12-01) to the kit-core `CourseDocument` the
 * content API (G4) will emit. Kept out of kit-core (no per-app adapters in the kit), as in G3a–G3c.
 *
 * Paths are taken from the server's own block ids, never from text: EC `title` → `L<n>.0`, `p004` → `L<n>.4`; Aquinas
 * block `index` i → `L<n>.<i+1>` (the lesson title, which Aquinas sends apart, is `L<n>.0`). Q&A: Aquinas sends
 * `questions[]` with answers; EC writes "Check yourself" and "Answers" as two numbered lists, paired here by their markers.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { escapeInline, inlineMarkdown } from '../../src/courses';
import { parseAccess } from '../../src/annotations';
import type { Access, ContentAudio, CourseDocument, Lesson, LessonBlock } from '../../src/types';
import type { BlockCue } from '../../src/timing';

export const fixture = (rel: string) => JSON.parse(readFileSync(join(__dirname, '..', rel), 'utf8')).data;

// --- shared ---------------------------------------------------------------------------------------------------------
interface ServerAccess { state: 'full' | 'free' | 'preview' | 'locked'; free_until_seconds?: number | null; fade_seconds?: number | null;
  commercial?: { audio_url: string; duration: number; label: string; script_key: string } | null; offer?: { key?: string; product_key?: string } | null }

/** A server audio access block (EC and Aquinas write the same shape; Aquinas's offer has a product key, EC's a key). */
export function serverAccess(a: ServerAccess | null | undefined): Access {
  if (!a) return { state: 'free' };
  return parseAccess({
    state: a.state === 'full' ? 'free' : a.state,
    freeUntilSeconds: a.free_until_seconds ?? null,
    fadeSeconds: a.fade_seconds ?? null,
    commercial: a.commercial ? { id: a.commercial.script_key, url: a.commercial.audio_url, durationSeconds: a.commercial.duration, label: a.commercial.label } : null,
    offerKey: a.offer?.key ?? a.offer?.product_key ?? null,
  });
}

interface Span { text: string; bold?: boolean; italic?: boolean }
/** Aquinas spans → inline Markdown (emphasis kept, whitespace kept outside the marks so they still close). */
export function spansMarkdown(spans: Span[] | undefined, text: string): string {
  if (!spans || !spans.length) return escapeInline(text);
  return spans.map((s) => {
    const m = (s.text || '').match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    if (!m[2]) return s.text;
    const mark = s.bold && s.italic ? '***' : s.bold ? '**' : s.italic ? '*' : '';
    return `${m[1]}${mark}${escapeInline(m[2])}${mark}${m[3]}`;
  }).join('');
}

// --- EC ---------------------------------------------------------------------------------------------------------------
interface EcBlock { id: string; kind: 'heading' | 'paragraph' | 'item'; level: number | null; marker: string | null; text: string }
export interface EcLesson { course: { key: string; title: string; access: string }; n: number; title: string; goal: string; minutes: number;
  state: 'full' | 'preview' | 'locked'; blocks: EcBlock[]; sources: string[]; preview: { remaining_label: string; offer: { key: string } } | null;
  audio: { path: string; duration: number; edition_key: string; chapter: number } | null }
export interface EcLessonAudio { edition_key: string; chapter: number; audio_url: string; duration: number; segments: Array<{ block: string; start: number; end: number }>; access?: ServerAccess }

/** EC's block id → the lesson path ("title" → L1.0, "p004" → L1.4). */
export function ecPath(n: number, id: string): string | null {
  if (id === 'title') return `L${n}.0`;
  const m = id.match(/^p(\d+)$/);
  return m ? `L${n}.${parseInt(m[1], 10)}` : null;
}
/** EC text is Markdown (bold): made safe as one inline block by the kit (no marker, no block syntax from the text). */
const ecMarkdown = (t: string) => inlineMarkdown(t);

export function ecLesson(l: EcLesson, audio: EcLessonAudio | null): Lesson {
  const n = l.n;
  // Sections: a heading and the items/paragraphs under it.
  const blocks: LessonBlock[] = [];
  const raw = l.blocks.filter((b) => ecPath(n, b.id));
  const sectionItems = (from: number) => { const out: EcBlock[] = []; for (let i = from; i < raw.length && raw[i].kind === 'item'; i++) out.push(raw[i]); return out; };
  const skip = new Set<string>();
  const answers = new Map<string, EcBlock>();
  // "Check yourself" (a heading + numbered items) followed by a heading + the same numbered items: questions and answers.
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].kind !== 'heading') continue;
    const qs = sectionItems(i + 1);
    const j = i + 1 + qs.length;
    if (!qs.length || j >= raw.length || raw[j].kind !== 'heading') continue;
    const as = sectionItems(j + 1);
    if (as.length !== qs.length || !qs.every((q, k) => q.marker && q.marker === as[k].marker)) continue;
    qs.forEach((q, k) => answers.set(q.id, as[k]));
    skip.add(raw[j].id);
    as.forEach((a) => skip.add(a.id));
  }
  for (const b of raw) {
    if (skip.has(b.id)) continue;
    const path = ecPath(n, b.id)!;
    const a = answers.get(b.id);
    if (a) blocks.push({ path, kind: 'qa', markdown: ecMarkdown(b.text), marker: b.marker, answer: [{ path: ecPath(n, a.id)!, markdown: ecMarkdown(a.text) }] });
    else if (b.kind === 'heading') blocks.push({ path, kind: 'heading', markdown: ecMarkdown(b.text), level: b.level ?? 2 });
    else if (b.kind === 'item') blocks.push({ path, kind: 'item', markdown: ecMarkdown(b.text), marker: b.marker });
    else blocks.push({ path, kind: 'paragraph', markdown: ecMarkdown(b.text) });
  }
  const access: Access = l.state === 'full' ? { state: 'free' }
    : parseAccess({ state: l.state, label: l.preview?.remaining_label ?? null, offerKey: l.preview?.offer?.key ?? null });
  let a: ContentAudio | null = null;
  if (audio) {
    const cues: BlockCue[] = audio.segments.map((s) => [s.start, s.end, ecPath(n, s.block)]).filter((c): c is BlockCue => !!c[2]);
    a = { url: audio.audio_url, durationSeconds: audio.duration, access: serverAccess(audio.access),
      timing: cues.length ? { v: 2, granularity: 'block', revisionId: `ec:${audio.edition_key}`, audioSha256: null, cues } : null };
  }
  return {
    id: `L${n}`, n, title: l.title, goal: l.goal, minutes: l.minutes, access, blocks,
    sources: l.sources?.length ? { label: 'Sources', items: l.sources.map((s, k) => ({ path: `L${n}.src${k + 1}`, markdown: escapeInline(s) })) } : null,
    readings: null, audio: a,
  };
}

export function ecCourse(key: string, title: string, lessons: Lesson[], editionKey: string, access: Access = { state: 'free' }): CourseDocument {
  return { id: `bk_ec_course_${key}`, title, revisionId: `ec:${editionKey}`, access, lessons };
}

// --- Learn Aquinas ------------------------------------------------------------------------------------------------------
interface AqBlock { index: number; kind: 'heading' | 'paragraph' | 'item'; marker: string | null; text: string; spans?: Span[] }
export interface AqLesson { course: { key: string; title: string; access: string }; n: number; title: string; locked: boolean;
  locked_label: string | null; learning_goal: string | null; blocks: AqBlock[];
  questions: Array<{ n: number; question: string; answer: AqBlock[] }>;
  sources: { label: string; items: AqBlock[] } | null;
  readings: Array<{ key: string; title: string; reference: string }>;
  audio: { edition_key: string; audio_url: string; duration: number; access?: ServerAccess } | null;
  offer: { product_key: string } | null }

/** Copy the Aquinas lesson payload does not carry (the app writes it); G4's server writes it into the course. */
export const AQ_COPY = { questions: 'Questions', readings: 'Readings' };

export function aqLesson(l: AqLesson): Lesson {
  const n = l.n;
  const blocks: LessonBlock[] = [{ path: `L${n}.0`, kind: 'heading', level: 1, markdown: escapeInline(l.title) }];
  for (const b of l.blocks) {
    const path = `L${n}.${b.index + 1}`;
    const markdown = spansMarkdown(b.spans, b.text);
    if (b.kind === 'heading') blocks.push({ path, kind: 'heading', level: 2, markdown });
    else if (b.kind === 'item') blocks.push({ path, kind: 'item', markdown, marker: b.marker });
    else blocks.push({ path, kind: 'paragraph', markdown });
  }
  if (l.questions.length) {
    blocks.push({ path: `L${n}.questions`, kind: 'heading', level: 2, markdown: escapeInline(AQ_COPY.questions) });
    for (const q of l.questions) {
      blocks.push({ path: `L${n}.q${q.n}`, kind: 'qa', marker: `${q.n}.`, markdown: escapeInline(q.question),
        answer: q.answer.map((a, k) => ({ path: `L${n}.q${q.n}.a${k + 1}`, markdown: spansMarkdown(a.spans, a.text) })) });
    }
  }
  const access: Access = l.locked
    ? parseAccess({ state: 'locked', label: l.locked_label, offerKey: l.offer?.product_key ?? null })
    : { state: 'free' };
  return {
    id: `L${n}`, n, title: l.title, goal: l.learning_goal, minutes: null, access, blocks,
    sources: l.sources?.items?.length ? { label: l.sources.label, items: l.sources.items.map((s, k) => ({ path: `L${n}.src${k + 1}`, markdown: spansMarkdown(s.spans, s.text) })) } : null,
    readings: l.readings.length ? { label: AQ_COPY.readings, items: l.readings.map((r, k) => ({ path: `L${n}.rd${k + 1}`, title: r.title, reference: r.reference,
      // "I:50:1" is Part I, Question 50, Article 1: the article's path in the Summa document (G3a: "I.2.3").
      target: { workId: null, path: r.key.replace(/:/g, '.') } })) } : null,
    audio: l.audio ? { url: l.audio.audio_url, durationSeconds: l.audio.duration, access: serverAccess(l.audio.access), timing: null } : null,
  };
}

export function aqCourse(key: string, title: string, lessons: Lesson[], access: Access): CourseDocument {
  return { id: `bk_aq_${key}`, title, revisionId: `aq:course:${key}`, access, lessons };
}
