import { deviceTimeZone } from './aquinas/timeZone';
import {
  ContentTreeError, parseAccess, parseAnnotation, parseContentTree, parseDailyItem, parseTiming, parseTreeNodeAnswer, parseWork,
  type Access, type ContentTreeAnswer, type TreeNode, type DailyItem, type DocumentRef, type Annotation, type BookDocument, type BundleManifest, type Playlist, type PlaylistRef, type QueueItem, type Timing, type Track, type Work,
} from '@libraryofages/kit-core';

/**
 * One-app G5: the shell's client for the one content API (G4, `/api/v1/content/*`, the app named by `X-App`). It sends
 * every request through the auth client's `request` (same API base, `X-App`, the session when there is one; a 401 on a
 * stale session ends it), and checks each answer's shape before the shell renders it: a malformed answer is a
 * `ContentError` with a sentence a person can read, never a crash. The access verdicts are the server's; nothing here
 * decides what a reader may see.
 */

/** The server's offer block (title, body, call to action…), keyed by `offerKey`. Shown as given. */
export interface OfferBlock {
  key: string;
  eyebrow?: string | null;
  title: string;
  body: string;
  cta?: string | null;
  dismiss?: string | null;
  price_label?: string | null;
  endorsement?: string | null;
  [k: string]: unknown;
}
export type Offers = Record<string, OfferBlock>;

export interface CatalogueEntry { id: string; title: string }
export interface CatalogueGroup { id: string; title: string; workIds: string[] }
export interface CatalogueSection { id: string; title: string; groups: CatalogueGroup[] }
export interface Catalogue { vertical: string; works: CatalogueEntry[]; sections?: CatalogueSection[] }
export interface WorkUnit { path: string; title: string; children: WorkUnit[]; articleCount?: number }
export interface CourseLessonEntry {
  id: string; title: string; document: DocumentRef; access: Access;
  /** The lesson's narration in minutes, when the API sends it (read if present; Chunk 9c). */
  audioMinutes?: number;
}
export interface CourseEntry extends CatalogueEntry {
  summary?: string | null;
  lessonCount?: number;
  /** How many lessons have narration (Ethiopian Bible courses). */
  recordedLessons?: number;
  audioMinutes?: number;
  access?: Access;
  moduleIds?: string[];
  openModuleIds?: string[];
}
export interface CourseAnswer { course: CourseEntry & { summary: string | null; lessons: CourseLessonEntry[] }; offers: Offers }
export interface DailyPart { title: string; document: DocumentRef; access: Access }
export type Scripture = { reference: string; text: string; translation: string; workId: string; editionId: string; path: string };
export type ArchiveDay = DailyArchiveDate & { devotional?: DailyPart; learning?: DailyPart };
export interface DailyAnswer extends DailyItem { scripture?: Scripture; offers?: Offers; devotional?: DailyPart; learning?: DailyPart }
export interface DailyArchiveDate { date: string; dateLabel: string; key: string }
export interface WorkAnswer { work: Work; units: WorkUnit[] | null; offers: Offers }
/** The daily email's state for this account, in the server's words (Aquinas's devotional). */
export interface EmailDelivery { state: string; label: string; body: string; action: { label: string; devotional_email: boolean } | null }
export interface DocumentAnswer { document: BookDocument; access: Access; offers: Offers; emailDelivery?: EmailDelivery }
export interface AnnotationsAnswer { revisionId: string | null; annotations: Annotation[]; offers: Offers }
export interface AudioAnswer { playlist: Playlist; offers: Offers }

export type RequestFn = <T>(path: string, opts: { method?: 'PUT'; body?: unknown; parse: (json: unknown, path: string) => T }) => Promise<T>;

export class ContentError extends Error {
  constructor(message: string, readonly path: string) { super(message); this.name = 'ContentError'; }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const bad = (path: string, what: string): never => { throw new ContentError(`The library sent something this app cannot read (${what}).`, path); };
const ID = /^[a-z]{2}_[A-Za-z0-9._:-]{1,120}$/;
export const COLLECTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$/;
export const UNIT_PATH = /^[A-Za-z0-9][A-Za-z0-9.:_-]{0,63}$/;
export const DOCUMENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;
export type NativeDocumentKind = 'devotional' | 'learning' | 'lesson';
export function isNativeDocumentKind(kind: string): kind is NativeDocumentKind {
  return kind === 'devotional' || kind === 'learning' || kind === 'lesson';
}
const seg = (id: string, path: string) => (ID.test(id) ? encodeURIComponent(id) : bad(path, `an id "${id}"`));
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function catalogueSections(raw: unknown, works: CatalogueEntry[], path: string): CatalogueSection[] {
  if (!Array.isArray(raw)) return bad(path, 'catalogue sections');
  const workIds = new Set(works.map((work) => work.id));
  const sectionIds = new Set<string>();
  const groupIds = new Set<string>();
  return raw.map((section: unknown) => {
    if (!isObj(section) || typeof section.id !== 'string' || !COLLECTION_ID.test(section.id) || sectionIds.has(section.id)
      || typeof section.title !== 'string' || !Array.isArray(section.groups)) return bad(path, 'a catalogue section');
    sectionIds.add(section.id);
    const groups = section.groups.map((group: unknown): CatalogueGroup => {
      if (!isObj(group) || typeof group.id !== 'string' || !COLLECTION_ID.test(group.id) || groupIds.has(group.id)
        || typeof group.title !== 'string' || !Array.isArray(group.workIds)
        || !group.workIds.every((id): id is string => typeof id === 'string' && workIds.has(id))) return bad(path, 'a catalogue collection');
      groupIds.add(group.id);
      return { id: group.id, title: group.title, workIds: [...new Set(group.workIds)] };
    });
    return { id: section.id, title: section.title, groups };
  });
}

function workUnits(raw: unknown, path: string): WorkUnit[] {
  if (!Array.isArray(raw)) return bad(path, 'a table of contents');
  return raw.map((unit: unknown) => {
    if (!isObj(unit) || typeof unit.path !== 'string' || !UNIT_PATH.test(unit.path) || typeof unit.title !== 'string')
      return bad(path, 'a table of contents entry');
    return {
      path: unit.path, title: unit.title, children: unit.children === undefined ? [] : workUnits(unit.children, path),
      ...(typeof unit.articleCount === 'number' ? { articleCount: unit.articleCount } : {}),
    };
  });
}

function unitQuery(unit: string | null | undefined, path: string) {
  if (unit == null) return '';
  if (!UNIT_PATH.test(unit)) return bad(path, 'a reading unit');
  return `unit=${encodeURIComponent(unit)}`;
}

function offers(raw: unknown): Offers {
  if (!isObj(raw)) return {};
  const out: Offers = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isObj(v) && typeof v.title === 'string' && typeof v.body === 'string') out[k] = { ...(v as OfferBlock), key: typeof v.key === 'string' ? v.key : k };
  }
  return out;
}

function scripture(value: unknown): Scripture | undefined {
  if (!isObj(value) || !['reference', 'text', 'translation', 'workId', 'editionId', 'path'].every(k =>
    typeof value[k] === 'string' && value[k].trim())) return;
  if (!/^bk_dr1899-[a-z0-9]+$/.test(String(value.workId)) || !/^ed_[a-z0-9._-]+$/i.test(String(value.editionId))
    || !/^\d+:\d+[a-z]?$/.test(String(value.path))) return;
  return value as Scripture;
}

export function localZone() {
  return encodeURIComponent(deviceTimeZone());
}
function dated(kind: NativeDocumentKind, id: string, separator = '?') {
  return (kind === 'devotional' || kind === 'learning') && isCalendarDate(id) ? separator + 'timezone=' + localZone() : '';
}

function dailyPart(raw: unknown, kind: 'devotional' | 'learning', key: string): DailyPart | undefined {
  if (isObj(raw) && isObj(raw.document) && raw.document.kind === kind && isCalendarDate(raw.document.id)) key = raw.document.id;
  if (!isObj(raw) || typeof raw.title !== 'string' || !raw.title.trim() || !DOCUMENT_ID.test(key)
    || raw.reader_path !== `/read-document/${kind}/${key}`) return undefined;
  return {
    title: raw.title,
    document: { kind, id: key, revisionId: typeof raw.revision_id === 'string' && raw.revision_id ? raw.revision_id : null },
    access: parseAccess(raw.access),
  };
}

function courseEntry(raw: Obj & CatalogueEntry): CourseEntry {
  return {
    id: raw.id, title: raw.title,
    ...(typeof raw.summary === 'string' ? { summary: raw.summary } : {}),
    ...(typeof raw.lessonCount === 'number' && raw.lessonCount >= 0 ? { lessonCount: raw.lessonCount } : {}),
    ...(typeof raw.recordedLessons === 'number' && raw.recordedLessons >= 0 ? { recordedLessons: raw.recordedLessons } : {}),
    ...(typeof raw.audioMinutes === 'number' && raw.audioMinutes > 0 ? { audioMinutes: raw.audioMinutes } : {}),
    ...(raw.access === undefined ? {} : { access: parseAccess(raw.access) }),
    ...(Array.isArray(raw.moduleIds) ? { moduleIds: lessonIds(raw.moduleIds, raw.id) } : {}),
    ...(Array.isArray(raw.openModuleIds) ? { openModuleIds: lessonIds(raw.openModuleIds, raw.id) } : {}),
  };
}

function lessonIds(ids: unknown[], courseId: string): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.startsWith(`${courseId}.`)
    && /^[1-9][0-9]{0,2}$/.test(id.slice(courseId.length + 1))))];
}

function document(raw: unknown, path: string, allowEmpty = false): BookDocument {
  if (!isObj(raw) || typeof raw.title !== 'string' || !Array.isArray(raw.chapters) || (!allowEmpty && raw.chapters.length === 0)) return bad(path, 'a document without chapters');
  raw.chapters.forEach((c, i) => {
    if (!isObj(c) || typeof c.title !== 'string' || typeof c.markdown !== 'string') bad(path, `chapter ${i + 1}`);
  });
  const chapters = (raw.chapters as Obj[]).map((c, i) => ({ ...c, index: i, wordCount: typeof c.wordCount === 'number' ? c.wordCount : 0 })) as unknown as BookDocument['chapters'];
  return { ...(raw as unknown as BookDocument), chapters, finishChapterIndex: typeof raw.finishChapterIndex === 'number' ? raw.finishChapterIndex : null };
}

function track(raw: unknown, i: number, path: string): Track {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string' || !isObj(raw.source)) return bad(path, `recording ${i + 1}`);
  const src = raw.source as Obj;
  if (src.kind !== 'url' || typeof src.url !== 'string') return bad(path, `recording ${i + 1} source`);
  return {
    ...(raw as unknown as Track), index: i,
    durationSeconds: typeof raw.durationSeconds === 'number' ? raw.durationSeconds : 0,
    backMatter: raw.backMatter === true,
    access: raw.access === undefined ? undefined : parseAccess(raw.access),
  };
}

export function parseDocumentAnswer(json: unknown, path: string, defaultAccess?: Access): DocumentAnswer {
  if (!isObj(json)) return bad(path, 'a document');
  const access = parseAccess(json.access ?? defaultAccess);
  const emailDelivery = parseEmailDelivery(json.emailDelivery);
  return { document: document(json.document, path, access.state === 'locked'), access, offers: offers(json.offers), ...(emailDelivery ? { emailDelivery } : {}) };
}

function parseEmailDelivery(x: unknown): EmailDelivery | null {
  if (!isObj(x) || typeof x.state !== 'string' || typeof x.label !== 'string' || typeof x.body !== 'string') return null;
  const a = isObj(x.action) && typeof x.action.label === 'string' && typeof x.action.devotional_email === 'boolean'
    ? { label: x.action.label, devotional_email: x.action.devotional_email } : null;
  return a || x.state === 'locked' ? { state: x.state, label: x.label, body: x.body, action: a } : null;
}

function parseAnnotationsAnswer(json: unknown, path: string): AnnotationsAnswer {
  if (!isObj(json) || !Array.isArray(json.annotations)) return bad(path, 'notes');
  const annotations = json.annotations.map(parseAnnotation).filter((a): a is Annotation => a !== null);
  return { revisionId: typeof json.revisionId === 'string' ? json.revisionId : null, annotations, offers: offers(json.offers) };
}

/** Chunk 9b: each playlist carries the way back to it (`Playlist.ref`), so the player can be rebuilt after a restart. */
function parseAudioAnswer(json: unknown, path: string, fallbackId: string, ref: PlaylistRef): AudioAnswer {
  if (!isObj(json) || !isObj(json.playlist) || !Array.isArray(json.playlist.tracks)) return bad(path, 'a recording list');
  const p = json.playlist;
  const tracks = (p.tracks as unknown[]).map((t, i) => track(t, i, path));
  return { playlist: { id: String(p.id ?? fallbackId), title: String(p.title ?? ''), tracks,
    finishTrackIndex: typeof p.finishTrackIndex === 'number' ? p.finishTrackIndex : null, ref }, offers: offers(json.offers) };
}

function parseTimingAnswer(json: unknown): Timing | null {
  return isObj(json) ? parseTiming(json.timing) : null;
}

/** A 404 from the API (the auth client's `ApiError`, or any error carrying `status: 404`). */
function isNotFound(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { status?: unknown }).status === 404;
}

/** The tree parsers' readable failure as a `ContentError`, like every other answer. */
function treeAnswer<T>(parse: (json: unknown) => T) {
  return (json: unknown, path: string): T => {
    try { return parse(json); } catch (e) {
      if (e instanceof ContentTreeError) return bad(path, `a table of contents: ${e.message}`);
      throw e;
    }
  };
}

const TREE_NODE_ID = /^[A-Za-z0-9][A-Za-z0-9._#:-]{0,127}$/;

export function createContentClient(request: RequestFn) {
  const base = '/api/v1/content';
  const ed = (work: string, edition: string, action: string, unit?: string | null, query = '') => {
    const p = `${base}/works/${seg(work, work)}/editions/${seg(edition, edition)}/${action}`;
    const params = [query, unitQuery(unit, p)].filter(Boolean).join('&');
    return params ? `${p}?${params}` : p;
  };
  const ref = (kind: NativeDocumentKind, id: string) => {
    if (!isNativeDocumentKind(kind) || !DOCUMENT_ID.test(id)) return bad(base, 'a document reference');
    return `${base}/documents/${kind}/${encodeURIComponent(id)}`;
  };
  return {
    catalogue: () => request(`${base}/catalogue`, {
      parse: (json, path): Catalogue => {
        if (!isObj(json) || !Array.isArray(json.works)) return bad(path, 'a catalogue');
        const works = (json.works as unknown[]).filter((w): w is CatalogueEntry => isObj(w) && typeof w.id === 'string' && ID.test(w.id) && typeof w.title === 'string');
        const sections = json.sections === undefined ? undefined : catalogueSections(json.sections, works, path);
        return { vertical: String(json.vertical ?? ''), works, ...(sections === undefined ? {} : { sections }) };
      },
    }),
    listeningPlan: () => request(`${base}/listening?mode=summary_then_book`, {
      parse: (json, path): QueueItem[] => {
        if (!isObj(json) || !Array.isArray(json.items)) return bad(path, 'a listening plan');
        const keys = new Set<string>();
        return json.items.map((item: unknown) => {
          if (!isObj(item) || typeof item.workId !== 'string' || !ID.test(item.workId)
            || typeof item.editionId !== 'string' || !ID.test(item.editionId) || typeof item.label !== 'string'
            || (item.kind !== 'summary' && item.kind !== 'book')) return bad(path, 'a listening item');
          const key = `${item.workId}:${item.kind}`;
          if (keys.has(key)) return bad(path, 'a duplicate listening item');
          keys.add(key);
          return { key, workId: item.workId, editionId: item.editionId, title: item.label, kind: item.kind, status: 'ready' };
        });
      },
    }),
    work: (workId: string, unit?: string | null) => request(`${base}/works/${seg(workId, workId)}${unit == null ? '' : `?${unitQuery(unit, workId)}`}`, {
      parse: (json, path): WorkAnswer => {
        if (!isObj(json)) return bad(path, 'a work');
        const parsed = parseWork(json.work);
        if (!parsed.work) return bad(path, 'a work without editions');
        return { work: parsed.work, units: json.units == null ? null : workUnits(json.units, path), offers: offers(json.offers) };
      },
    }),
    document: (workId: string, editionId: string, unit?: string | null) => request(ed(workId, editionId, 'document', unit), {
      parse: (json, path) => parseDocumentAnswer(json, path, { state: 'free' }),
    }),
    annotations: (workId: string, editionId: string, unit?: string | null) => request(ed(workId, editionId, 'annotations', unit), {
      parse: parseAnnotationsAnswer,
    }),
    audio: (workId: string, editionId: string, unit?: string | null) => request(ed(workId, editionId, 'audio', unit), {
      parse: (json, path) => parseAudioAnswer(json, path, `${workId}:${editionId}`, { kind: 'edition', workId, editionId, ...(unit == null ? {} : { unit }) }),
    }),
    timing: (workId: string, editionId: string, trackIndex: number, unit?: string | null) => request(ed(workId, editionId, 'timing', unit, `track=${Math.max(0, Math.floor(trackIndex))}`), {
      parse: parseTimingAnswer,
    }),
    documentRef: (kind: NativeDocumentKind, id: string) => request(ref(kind, id) + dated(kind, id), { parse: parseDocumentAnswer }),
    annotationsRef: (kind: NativeDocumentKind, id: string) => request(`${ref(kind, id)}/annotations` + dated(kind, id), { parse: parseAnnotationsAnswer }),
    audioRef: (kind: NativeDocumentKind, id: string) => request(`${ref(kind, id)}/audio` + dated(kind, id), {
      parse: (json, path) => parseAudioAnswer(json, path, `${kind}:${id}`, { kind: 'document', docKind: kind, id }),
    }),
    timingRef: (kind: NativeDocumentKind, id: string, trackIndex: number) => request(
      `${ref(kind, id)}/timing?track=${Math.max(0, Math.floor(trackIndex))}` + dated(kind, id, '&'), { parse: parseTimingAnswer },
    ),
    /** Switch the daily email on or off; answers with its new state. */
    setDailyEmail: (on: boolean) => request('/api/aq/me/preferences', { method: 'PUT', body: { devotional_email: on }, parse: (json, path): EmailDelivery =>
      parseEmailDelivery(isObj(json) && isObj(json.data) ? json.data.email_delivery : null) ?? bad(path, 'the daily email') }),
    /**
     * The daily section's item for the reader's own calendar day (`dailyDateKey`); the server picks it. Served by the
     * content API from the gate that turns a daily vertical on (Aquinas, G7); until then the section shows the refusal.
     */
    daily: (date: string, local = false) => request(`${base}/daily?date=${encodeURIComponent(date)}` + (local ? '&timezone=' + localZone() : ''), {
      parse: (json, path): DailyAnswer => {
        const raw = isObj(json) ? json.item ?? json : null;
        const item = parseDailyItem(raw);
        if (!item || !isObj(raw)) return bad(path, "today's item");
        const devotional = dailyPart(raw.devotional, 'devotional', item.key);
        const learning = dailyPart(raw.learning, 'learning', item.key);
        return { ...item, ...(local ? { scripture: scripture(raw.scripture), offers: offers(isObj(json) ? json.offers : {}) } : {}), ...(devotional && { devotional }), ...(learning && { learning }) };
      },
    }),
    formationArchive: (before: string) => request(`${base}/daily/archive?through=${encodeURIComponent(before)}&timezone=${localZone()}`, {
      parse: (json, path) => {
        if (!isObj(json) || !Array.isArray(json.dates)) return bad(path, 'a dated archive');
        const dates = new Map<string, ArchiveDay>();
        for (const row of json.dates) {
          if (!isObj(row) || !isCalendarDate(row.date) || typeof row.key !== 'string' || typeof row.dateLabel !== 'string')
            return bad(path, 'an archive day');
          if (row.date >= before) continue;
          dates.set(row.date, { date: row.date, key: row.key, dateLabel: row.dateLabel,
            devotional: dailyPart(row.devotional, 'devotional', row.date), learning: dailyPart(row.learning, 'learning', row.date) });
        }
        return { dates: [...dates.values()].sort((a, b) => b.date.localeCompare(a.date)), offers: offers(json.offers) };
      },
    }),
    /** The Aquinas archive supplies available dates. The daily endpoint resolves each reader part. */
    dailyArchive: (before: string) => request(`/api/aq/archive?through=${encodeURIComponent(before)}`, {
      parse: (json, path): DailyArchiveDate[] => {
        const data = isObj(json) ? json.data : null;
        if (!isObj(data) || !Array.isArray(data.dates)) return bad(path, 'daily archive dates');
        const dates = new Map<string, DailyArchiveDate>();
        for (const row of data.dates) {
          if (!isObj(row) || !isCalendarDate(row.date) || typeof row.date_label !== 'string' || !row.date_label.trim()
            || typeof row.key !== 'string' || !DOCUMENT_ID.test(row.key)) return bad(path, 'a daily archive date');
          if (row.date < before && !dates.has(row.date)) dates.set(row.date, { date: row.date, dateLabel: row.date_label, key: row.key });
        }
        return [...dates.values()].sort((a, b) => b.date.localeCompare(a.date));
      },
    }),
    /** The vertical's courses (titles; each opens as a course document). Served from the gate that turns courses on (G6a/G7). */
    courses: () => request(`${base}/courses`, {
      parse: (json, path): CourseEntry[] => {
        if (!isObj(json) || !Array.isArray(json.courses)) return bad(path, 'a course list');
        return (json.courses as unknown[]).filter((w): w is Obj & CatalogueEntry =>
          isObj(w) && typeof w.id === 'string' && typeof w.title === 'string').map(courseEntry);
      },
    }),
    course: (id: string) => request(`${base}/courses/${encodeURIComponent(id)}`, {
      parse: (json, path): CourseAnswer => {
        if (!isObj(json) || !isObj(json.course) || typeof json.course.id !== 'string' || typeof json.course.title !== 'string' || !Array.isArray(json.course.lessons)) return bad(path, 'a course');
        const course = json.course;
        const lessons: CourseLessonEntry[] = (course.lessons as unknown[]).map(lesson => {
          if (!isObj(lesson) || typeof lesson.id !== 'string' || typeof lesson.title !== 'string' ||
              !isObj(lesson.document) || lesson.document.kind !== 'lesson' || typeof lesson.document.id !== 'string') return bad(path, 'a lesson');
          return { id: lesson.id, title: lesson.title, document: { kind: lesson.document.kind, id: lesson.document.id }, access: parseAccess(lesson.access),
            ...(typeof lesson.audioMinutes === 'number' && lesson.audioMinutes > 0 ? { audioMinutes: lesson.audioMinutes } : {}) };
        });
        return { course: { ...courseEntry(course as Obj & CatalogueEntry),
          summary: typeof course.summary === 'string' ? course.summary : null, lessons }, offers: offers(json.offers) };
      },
    }),
    /**
     * The app's content tree (`/toc`, docs/contracts.md "Content tree"). Null when the vertical has no tree (404): the app
     * then behaves as before. Any other failure is thrown.
     */
    toc: async (): Promise<(ContentTreeAnswer & { offers: Offers }) | null> => {
      try {
        // The tree's offer blocks (locked items name them by `listen.offerKey`) come with it.
        return await request(`${base}/toc`, {
          parse: (json, path) => ({ ...treeAnswer(parseContentTree)(json, path), offers: offers(isObj(json) ? json.offers : null) }),
        });
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
    /** One tree node with its children filled in (`/toc?node=`; Aquinas questions load their articles this way). */
    tocNode: (id: string, rememberOffers?: (value: Offers) => void): Promise<TreeNode> => {
      if (!TREE_NODE_ID.test(id)) return Promise.reject(new ContentError(`The library sent something this app cannot read (a node id "${id}").`, `${base}/toc`));
      return request(`${base}/toc?node=${encodeURIComponent(id)}`, { parse: (json, path) => {
        const node = treeAnswer(parseTreeNodeAnswer)(json, path);
        if (isObj(json)) rememberOffers?.(offers(json.offers));
        return node;
      } });
    },
    manifest: (workId: string, editionId: string, unit?: string | null) => request(ed(workId, editionId, 'manifest', unit), {
      parse: (json, path): BundleManifest => {
        if (!isObj(json) || !isObj(json.manifest) || typeof json.manifest.id !== 'string') return bad(path, 'a download manifest');
        return json.manifest as unknown as BundleManifest;
      },
    }),
  };
}

export type ContentClient = ReturnType<typeof createContentClient>;

/** The download id of an edition: `bk_…~ed_…` (both born-with ids); the downloads engine asks the manifest by it. */
export const downloadId = (workId: string, editionId: string) => `${workId}~${editionId}`;
